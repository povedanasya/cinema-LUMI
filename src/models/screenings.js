const db = require('../db');
const { PG, UserError } = require('../utils/sql');

async function findById(id) {
  const { rows } = await db.query(`
    SELECT s.id, to_char(s.starts_at, 'YYYY-MM-DD HH24:MI') AS starts_at,
           s.format, s.base_price, s.hall_id,
           h.name AS hall_name,
           m.id AS movie_id, m.title, m.age_rating, m.duration_min, m.poster_key
      FROM screenings s
      JOIN halls  h ON h.id = s.hall_id
      JOIN movies m ON m.id = s.movie_id
     WHERE s.id = $1
  `, [id]);
  return rows[0] ?? null;
}

async function getSeatMap(screeningId) {
  const { rows } = await db.query(`
    SELECT se.id, se.row_num, se.seat_num, se.seat_type,
           ROUND(s.base_price * st.price_multiplier) AS price,
           EXISTS (SELECT 1 FROM tickets t
                    WHERE t.screening_id = s.id AND t.seat_id = se.id) AS taken
      FROM screenings s
      JOIN seats      se ON se.hall_id = s.hall_id
      JOIN seat_types st ON st.code = se.seat_type
     WHERE s.id = $1
     ORDER BY se.row_num, se.seat_num
  `, [screeningId]);

  const byRow = new Map();
  for (const seat of rows) {
    if (!byRow.has(seat.row_num)) byRow.set(seat.row_num, []);
    byRow.get(seat.row_num).push(seat);
  }
  return [...byRow].map(([row, seats]) => ({ row, seats }));
}

async function getPrices(screeningId) {
  const { rows } = await db.query(`
    SELECT st.code, st.name, ROUND(s.base_price * st.price_multiplier) AS price
      FROM screenings s
     CROSS JOIN seat_types st
     WHERE s.id = $1
       AND EXISTS (SELECT 1 FROM seats se WHERE se.hall_id = s.hall_id AND se.seat_type = st.code)
     ORDER BY st.price_multiplier
  `, [screeningId]);
  return rows;
}

async function listForAdmin({ date, hallId = null }) {
  const { rows } = await db.query(`
    SELECT s.id,
           to_char(s.starts_at, 'YYYY-MM-DD HH24:MI') AS starts_at,
           to_char(s.ends_at, 'HH24:MI') AS ends_time,
           s.format, s.base_price,
           m.id AS movie_id, m.title,
           h.name AS hall_name,
           (SELECT COUNT(*) FROM seats se WHERE se.hall_id = s.hall_id) AS capacity,
           (SELECT COUNT(*) FROM tickets t WHERE t.screening_id = s.id) AS sold,
           (SELECT COUNT(*) FROM bookings b WHERE b.screening_id = s.id) AS bookings
      FROM screenings s
      JOIN movies m ON m.id = s.movie_id
      JOIN halls  h ON h.id = s.hall_id
     WHERE s.starts_at::date = $1::date
       AND ($2::int IS NULL OR s.hall_id = $2)
     ORDER BY s.starts_at, h.id
  `, [date, hallId]);
  return rows;
}

async function findForEdit(id) {
  const { rows } = await db.query(`
    SELECT s.id, s.movie_id, s.hall_id, s.format, s.base_price,
           to_char(s.starts_at, 'YYYY-MM-DD') AS date,
           to_char(s.starts_at, 'HH24:MI')    AS time,
           (SELECT COUNT(*) FROM bookings b WHERE b.screening_id = s.id) AS bookings
      FROM screenings s
     WHERE s.id = $1
  `, [id]);
  return rows[0] ?? null;
}

function translateError(err) {
  if (err.code === PG.EXCLUSION_VIOLATION) {
    return new UserError('У цьому залі на цей час уже є інший сеанс (з урахуванням 20 хвилин на прибирання).');
  }
  if (err.code === PG.FOREIGN_KEY_VIOLATION) {
    return new UserError('Обраний фільм або зал не існує.');
  }
  return err;
}

async function create(d) {
  try {
    const { rows: [{ id }] } = await db.query(`
      INSERT INTO screenings (movie_id, hall_id, starts_at, format, base_price)
      VALUES ($1, $2, ($3::date + $4::time), $5, $6)
      RETURNING id
    `, [d.movie_id, d.hall_id, d.date, d.time, d.format, d.base_price]);
    return id;
  } catch (err) {
    throw translateError(err);
  }
}

async function update(id, d) {
  try {
    await db.transaction(async (client) => {
      const { rows: [current] } = await client.query(`
        SELECT s.hall_id, (SELECT COUNT(*) FROM bookings b WHERE b.screening_id = s.id) AS bookings
          FROM screenings s WHERE s.id = $1 FOR UPDATE
      `, [id]);
      if (!current) throw new UserError('Сеанс не знайдено.');
      if (current.bookings > 0 && current.hall_id !== d.hall_id) {
        throw new UserError('Зал не можна змінити: на сеанс уже є бронювання на конкретні місця.');
      }
      await client.query(`
        UPDATE screenings
           SET movie_id = $1, hall_id = $2, starts_at = ($3::date + $4::time),
               format = $5, base_price = $6
         WHERE id = $7
      `, [d.movie_id, d.hall_id, d.date, d.time, d.format, d.base_price, id]);
    });
  } catch (err) {
    throw translateError(err);
  }
}

async function remove(id) {
  return db.transaction(async (client) => {
    await client.query('SELECT id FROM screenings WHERE id = $1 FOR UPDATE', [id]);
    const { rows: [{ count }] } = await client.query(
      'SELECT COUNT(*) AS count FROM bookings WHERE screening_id = $1', [id]);
    if (count > 0) throw new UserError('Сеанс не можна видалити: на нього вже є бронювання.');
    await client.query('DELETE FROM screenings WHERE id = $1', [id]);
  });
}

module.exports = {
  findById, getSeatMap, getPrices,
  listForAdmin, findForEdit, create, update, remove,
};
