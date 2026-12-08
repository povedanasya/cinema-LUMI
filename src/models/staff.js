const db = require('../db');
const { hashPassword, verifyPassword } = require('../auth/password');
const { PG, UserError } = require('../utils/sql');

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_MINUTES = 15;

async function findForLogin(email) {
  const { rows } = await db.query(`
    SELECT id, full_name, email, role, password_hash, is_active,
           locked_until > LOCALTIMESTAMP AS locked
      FROM staff_users
     WHERE lower(email) = lower($1)
  `, [email]);
  return rows[0] ?? null;
}

async function registerFailure(id) {
  await db.query(`
    UPDATE staff_users
       SET failed_attempts = CASE WHEN failed_attempts + 1 >= $2 THEN 0 ELSE failed_attempts + 1 END,
           locked_until    = CASE WHEN failed_attempts + 1 >= $2
                                  THEN LOCALTIMESTAMP(0) + make_interval(mins => $3)
                                  ELSE locked_until END
     WHERE id = $1
  `, [id, MAX_FAILED_ATTEMPTS, LOCK_MINUTES]);
}

async function registerSuccess(id) {
  await db.query(`
    UPDATE staff_users
       SET failed_attempts = 0, locked_until = NULL, last_login_at = LOCALTIMESTAMP(0)
     WHERE id = $1
  `, [id]);
}

async function createSession(userId, tokenHash, userAgent, ttlHours) {
  await db.query('DELETE FROM staff_sessions WHERE expires_at <= LOCALTIMESTAMP');
  await db.query(`
    INSERT INTO staff_sessions (token_hash, user_id, expires_at, user_agent)
    VALUES ($1, $2, LOCALTIMESTAMP(0) + make_interval(hours => $3), $4)
  `, [tokenHash, userId, ttlHours, userAgent ? userAgent.slice(0, 300) : null]);
}

async function findBySession(tokenHash) {
  const { rows } = await db.query(`
    SELECT u.id, u.full_name, u.email, u.role
      FROM staff_sessions s
      JOIN staff_users u ON u.id = s.user_id
     WHERE s.token_hash = $1
       AND s.expires_at > LOCALTIMESTAMP
       AND u.is_active
  `, [tokenHash]);
  return rows[0] ?? null;
}

async function deleteSession(tokenHash) {
  await db.query('DELETE FROM staff_sessions WHERE token_hash = $1', [tokenHash]);
}

async function list() {
  const { rows } = await db.query(`
    SELECT u.id, u.full_name, u.email, u.role, u.is_active,
           to_char(u.last_login_at, 'YYYY-MM-DD HH24:MI') AS last_login_at,
           u.locked_until > LOCALTIMESTAMP AS locked,
           (SELECT COUNT(*) FROM staff_sessions s
             WHERE s.user_id = u.id AND s.expires_at > LOCALTIMESTAMP) AS sessions
      FROM staff_users u
     ORDER BY u.is_active DESC, u.role, u.full_name
  `);
  return rows;
}

async function findById(id) {
  const { rows } = await db.query(
    'SELECT id, full_name, email, role, is_active FROM staff_users WHERE id = $1', [id]);
  return rows[0] ?? null;
}

function translateError(err) {
  if (err.code === PG.UNIQUE_VIOLATION) return new UserError('Працівник з такою поштою вже існує.');
  return err;
}

async function create({ full_name, email, role, password }) {
  try {
    const { rows: [{ id }] } = await db.query(`
      INSERT INTO staff_users (full_name, email, role, password_hash)
      VALUES ($1, $2, $3, $4)
      RETURNING id
    `, [full_name, email, role, await hashPassword(password)]);
    return id;
  } catch (err) {
    throw translateError(err);
  }
}

async function update(id, { full_name, email, role, is_active, password }, actingUserId) {
  if (id === actingUserId && (role !== 'admin' || !is_active)) {
    throw new UserError('Не можна змінити власну роль або вимкнути власний обліковий запис.');
  }
  try {
    await db.transaction(async (client) => {
      await client.query(`SELECT id FROM staff_users WHERE role = 'admin' FOR UPDATE`);

      await client.query(`
        UPDATE staff_users
           SET full_name = $1, email = $2, role = $3, is_active = $4
         WHERE id = $5
      `, [full_name, email, role, is_active, id]);

      if (password) {
        await client.query('UPDATE staff_users SET password_hash = $1, failed_attempts = 0, locked_until = NULL WHERE id = $2',
          [await hashPassword(password), id]);
        await client.query('DELETE FROM staff_sessions WHERE user_id = $1', [id]);
      }

      const { rows: [{ admins }] } = await client.query(
        `SELECT COUNT(*) AS admins FROM staff_users WHERE role = 'admin' AND is_active`);
      if (admins === 0) throw new UserError('У системі має залишитися хоча б один активний адміністратор.');
    });
  } catch (err) {
    throw translateError(err);
  }
}

async function changeOwnPassword(id, currentPassword, newPassword, keepTokenHash) {
  const { rows: [user] } = await db.query('SELECT password_hash FROM staff_users WHERE id = $1', [id]);
  if (!user || !(await verifyPassword(currentPassword, user.password_hash))) {
    throw new UserError('Поточний пароль неправильний.');
  }
  await db.transaction(async (client) => {
    await client.query('UPDATE staff_users SET password_hash = $1 WHERE id = $2', [await hashPassword(newPassword), id]);
    await client.query('DELETE FROM staff_sessions WHERE user_id = $1 AND token_hash <> $2', [id, keepTokenHash]);
  });
}

module.exports = {
  MAX_FAILED_ATTEMPTS, LOCK_MINUTES,
  findForLogin, registerFailure, registerSuccess,
  createSession, findBySession, deleteSession,
  list, findById, create, update, changeOwnPassword,
};
