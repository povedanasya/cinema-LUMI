const db = require('../db');
const { UserError } = require('../utils/sql');

async function summary(movieId) {
  const { rows } = await db.query(`
    SELECT r.rating, COUNT(*) AS count
      FROM reviews r
     WHERE r.movie_id = $1 AND NOT r.is_hidden
     GROUP BY r.rating
  `, [movieId]);
  const distribution = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
  let total = 0;
  let sum = 0;
  for (const row of rows) {
    distribution[row.rating] = row.count;
    total += row.count;
    sum += row.rating * row.count;
  }
  return { average: total ? Math.round((sum / total) * 10) / 10 : null, count: total, distribution };
}

async function latest(movieId, limit = 8) {
  const { rows } = await db.query(`
    SELECT r.id, r.rating, r.comment,
           to_char(COALESCE(r.updated_at, r.created_at), 'YYYY-MM-DD') AS date,
           split_part(c.full_name, ' ', 1)
             || COALESCE(' ' || NULLIF(left(split_part(c.full_name, ' ', 2), 1), '') || '.', '') AS author
      FROM reviews r
      JOIN customers c ON c.id = r.customer_id
     WHERE r.movie_id = $1 AND NOT r.is_hidden AND r.comment IS NOT NULL
     ORDER BY COALESCE(r.updated_at, r.created_at) DESC, r.id DESC
     LIMIT $2
  `, [movieId, limit]);
  return rows;
}

async function submit({ movieId, code, email, rating, comment }) {
  const { rows } = await db.query(`
    SELECT b.id AS booking_id, b.customer_id, b.status,
           s.movie_id, s.starts_at <= LOCALTIMESTAMP AS started
      FROM bookings b
      JOIN customers  c ON c.id = b.customer_id
      JOIN screenings s ON s.id = b.screening_id
     WHERE b.code = $1 AND lower(c.email) = lower($2)
  `, [code, email]);
  const booking = rows[0];

  if (!booking) throw new UserError('Бронювання з таким кодом і поштою не знайдено.');
  if (booking.movie_id !== movieId) throw new UserError('Це бронювання на інший фільм.');
  if (booking.status !== 'paid') throw new UserError('Оцінити фільм можна лише за оплаченим бронюванням.');
  if (!booking.started) throw new UserError('Оцінку можна поставити після початку сеансу.');

  return upsert({ movieId, customerId: booking.customer_id, bookingId: booking.booking_id, rating, comment });
}

async function upsert({ movieId, customerId, bookingId, rating, comment }) {
  const { rows: [saved] } = await db.query(`
    INSERT INTO reviews (movie_id, customer_id, booking_id, rating, comment)
    VALUES ($1, $2, $3, $4, $5)
    ON CONFLICT (movie_id, customer_id) DO UPDATE
       SET rating = EXCLUDED.rating,
           comment = EXCLUDED.comment,
           booking_id = EXCLUDED.booking_id,
           updated_at = LOCALTIMESTAMP(0)
    RETURNING id, (xmax <> 0) AS updated
  `, [movieId, customerId, bookingId, rating, comment]);
  return saved;
}

async function eligibleBooking(customerId, movieId) {
  const { rows } = await db.query(`
    SELECT b.id, to_char(s.starts_at, 'YYYY-MM-DD HH24:MI') AS starts_at
      FROM bookings b JOIN screenings s ON s.id = b.screening_id
     WHERE b.customer_id = $1 AND s.movie_id = $2
       AND b.status = 'paid' AND s.starts_at <= LOCALTIMESTAMP
     ORDER BY s.starts_at DESC
     LIMIT 1
  `, [customerId, movieId]);
  return rows[0] ?? null;
}

async function mine(customerId, movieId) {
  const { rows } = await db.query(
    'SELECT rating, comment, is_hidden FROM reviews WHERE customer_id = $1 AND movie_id = $2', [customerId, movieId]);
  return rows[0] ?? null;
}

async function submitAsCustomer({ movieId, customerId, rating, comment }) {
  const booking = await eligibleBooking(customerId, movieId);
  if (!booking) throw new UserError('Оцінити фільм можна після сеансу за оплаченим квитком.');
  return upsert({ movieId, customerId, bookingId: booking.id, rating, comment });
}

const PAGE_SIZE = 30;

async function listForAdmin({ hidden = null, page = 1 }) {
  const { rows } = await db.query(`
    SELECT r.id, r.rating, r.comment, r.is_hidden,
           to_char(COALESCE(r.updated_at, r.created_at), 'YYYY-MM-DD HH24:MI') AS date,
           m.id AS movie_id, m.title,
           c.full_name, c.email, b.code,
           COUNT(*) OVER () AS total_count
      FROM reviews r
      JOIN movies    m ON m.id = r.movie_id
      JOIN customers c ON c.id = r.customer_id
      JOIN bookings  b ON b.id = r.booking_id
     WHERE ($1::boolean IS NULL OR r.is_hidden = $1)
     ORDER BY COALESCE(r.updated_at, r.created_at) DESC, r.id DESC
     LIMIT $2 OFFSET $3
  `, [hidden, PAGE_SIZE, (page - 1) * PAGE_SIZE]);
  const total = rows[0]?.total_count ?? 0;
  return { rows, total, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)) };
}

async function setHidden(id, hidden) {
  const { rows } = await db.query(
    'UPDATE reviews SET is_hidden = $2 WHERE id = $1 RETURNING movie_id', [id, hidden]);
  return rows[0] ?? null;
}

module.exports = { summary, latest, submit, submitAsCustomer, eligibleBooking, mine, listForAdmin, setHidden };
