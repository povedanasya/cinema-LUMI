const db = require('../db');
const { hashPassword, verifyPassword } = require('../auth/password');
const { UserError } = require('../utils/sql');

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_MINUTES = 15;

class ClaimRequiredError extends UserError {}

async function register({ fullName, email, phone, password, claimCode }) {
  return db.transaction(async (client) => {
    const { rows: [existing] } = await client.query(`
      SELECT c.id, c.password_hash IS NOT NULL AS registered,
             (SELECT COUNT(*) FROM bookings b WHERE b.customer_id = c.id) AS bookings
        FROM customers c
       WHERE c.email = $1
         FOR UPDATE
    `, [email]);

    if (existing?.registered) {
      throw new UserError('Обліковий запис із цією поштою вже існує. Увійдіть або скористайтеся іншою поштою.');
    }

    if (existing && existing.bookings > 0) {
      if (!claimCode) {
        throw new ClaimRequiredError('На цю пошту вже є бронювання. Щоб додати їх до кабінету, вкажіть код будь-якого з них.');
      }
      const { rowCount } = await client.query(
        'SELECT 1 FROM bookings WHERE customer_id = $1 AND code = $2', [existing.id, claimCode]);
      if (!rowCount) throw new ClaimRequiredError('Цей код не належить бронюванням на цю пошту.');
    }

    const passwordHash = await hashPassword(password);
    if (existing) {
      await client.query(`
        UPDATE customers
           SET full_name = $2, phone = COALESCE($3, phone),
               password_hash = $4, registered_at = LOCALTIMESTAMP(0)
         WHERE id = $1
      `, [existing.id, fullName, phone, passwordHash]);
      return existing.id;
    }

    const { rows: [{ id }] } = await client.query(`
      INSERT INTO customers (full_name, email, phone, password_hash, registered_at)
      VALUES ($1, $2, $3, $4, LOCALTIMESTAMP(0))
      RETURNING id
    `, [fullName, email, phone, passwordHash]);
    return id;
  });
}

async function findForLogin(email) {
  const { rows } = await db.query(`
    SELECT id, full_name, password_hash, locked_until > LOCALTIMESTAMP AS locked
      FROM customers
     WHERE email = lower($1) AND password_hash IS NOT NULL
  `, [email]);
  return rows[0] ?? null;
}

async function registerFailure(id) {
  await db.query(`
    UPDATE customers
       SET failed_attempts = CASE WHEN failed_attempts + 1 >= $2 THEN 0 ELSE failed_attempts + 1 END,
           locked_until    = CASE WHEN failed_attempts + 1 >= $2
                                  THEN LOCALTIMESTAMP(0) + make_interval(mins => $3)
                                  ELSE locked_until END
     WHERE id = $1
  `, [id, MAX_FAILED_ATTEMPTS, LOCK_MINUTES]);
}

async function registerSuccess(id) {
  await db.query(
    'UPDATE customers SET failed_attempts = 0, locked_until = NULL, last_login_at = LOCALTIMESTAMP(0) WHERE id = $1', [id]);
}

async function createSession(customerId, tokenHash, userAgent, ttlDays) {
  await db.query('DELETE FROM customer_sessions WHERE expires_at <= LOCALTIMESTAMP');
  await db.query(`
    INSERT INTO customer_sessions (token_hash, customer_id, expires_at, user_agent)
    VALUES ($1, $2, LOCALTIMESTAMP(0) + make_interval(days => $3), $4)
  `, [tokenHash, customerId, ttlDays, userAgent ? userAgent.slice(0, 300) : null]);
}

async function findBySession(tokenHash) {
  const { rows } = await db.query(`
    SELECT c.id, c.full_name, c.email, c.phone
      FROM customer_sessions s
      JOIN customers c ON c.id = s.customer_id
     WHERE s.token_hash = $1
       AND s.expires_at > LOCALTIMESTAMP
       AND c.password_hash IS NOT NULL
  `, [tokenHash]);
  return rows[0] ?? null;
}

async function deleteSession(tokenHash) {
  await db.query('DELETE FROM customer_sessions WHERE token_hash = $1', [tokenHash]);
}

async function updateProfile(id, { fullName, phone }) {
  await db.query('UPDATE customers SET full_name = $2, phone = $3 WHERE id = $1', [id, fullName, phone]);
}

async function changePassword(id, currentPassword, newPassword, keepTokenHash) {
  const { rows: [row] } = await db.query('SELECT password_hash FROM customers WHERE id = $1', [id]);
  if (!row?.password_hash || !(await verifyPassword(currentPassword, row.password_hash))) {
    throw new UserError('Поточний пароль неправильний.');
  }
  await db.transaction(async (client) => {
    await client.query('UPDATE customers SET password_hash = $2 WHERE id = $1', [id, await hashPassword(newPassword)]);
    await client.query('DELETE FROM customer_sessions WHERE customer_id = $1 AND token_hash <> $2', [id, keepTokenHash]);
  });
}

async function bookings(customerId) {
  const { rows } = await db.query(`
    SELECT b.code, b.status,
           to_char(s.starts_at, 'YYYY-MM-DD HH24:MI') AS starts_at,
           s.starts_at <= LOCALTIMESTAMP AS started,
           (b.status = 'booked' AND s.starts_at > LOCALTIMESTAMP) AS can_cancel,
           s.format, h.name AS hall_name,
           m.id AS movie_id, m.title, m.age_rating, m.poster_key,
           (SELECT COUNT(*) FROM tickets t WHERE t.booking_id = b.id)                 AS seats,
           (SELECT COALESCE(SUM(t.price), 0) FROM tickets t WHERE t.booking_id = b.id) AS total,
           r.rating AS my_rating
      FROM bookings   b
      JOIN screenings s ON s.id = b.screening_id
      JOIN halls      h ON h.id = s.hall_id
      JOIN movies     m ON m.id = s.movie_id
      LEFT JOIN reviews r ON r.movie_id = m.id AND r.customer_id = b.customer_id
     WHERE b.customer_id = $1
     ORDER BY s.starts_at DESC
  `, [customerId]);
  return {
    upcoming: rows.filter((b) => !b.started && b.status !== 'cancelled').reverse(),
    past: rows.filter((b) => b.started || b.status === 'cancelled'),
  };
}

async function reviews(customerId) {
  const { rows } = await db.query(`
    SELECT r.rating, r.comment, r.is_hidden,
           to_char(COALESCE(r.updated_at, r.created_at), 'YYYY-MM-DD') AS date,
           m.id AS movie_id, m.title
      FROM reviews r JOIN movies m ON m.id = r.movie_id
     WHERE r.customer_id = $1
     ORDER BY COALESCE(r.updated_at, r.created_at) DESC
  `, [customerId]);
  return rows;
}

async function stats(customerId) {
  const { rows } = await db.query(`
    SELECT COUNT(DISTINCT s.movie_id) FILTER (WHERE b.status = 'paid' AND s.starts_at <= LOCALTIMESTAMP) AS movies_watched,
           COUNT(t.id) FILTER (WHERE b.status = 'paid')                                            AS tickets,
           COALESCE(SUM(t.full_price - t.price) FILTER (WHERE b.status = 'paid'), 0)                AS saved
      FROM bookings b
      JOIN screenings s ON s.id = b.screening_id
      LEFT JOIN tickets t ON t.booking_id = b.id
     WHERE b.customer_id = $1
  `, [customerId]);
  return rows[0];
}

module.exports = {
  MAX_FAILED_ATTEMPTS, LOCK_MINUTES, ClaimRequiredError,
  register, findForLogin, registerFailure, registerSuccess,
  createSession, findBySession, deleteSession,
  updateProfile, changePassword, bookings, reviews, stats,
};
