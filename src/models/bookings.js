const db = require('../db');
const { generateBookingCode } = require('../utils/booking-code');
const { UserError, escapeLike } = require('../utils/sql');
const { priceTickets } = require('../pricing');
const { BOOKING_CLOSE_MINUTES } = require('../config');

class BookingError extends Error {}

const UNIQUE_VIOLATION = '23505';

async function create({ screeningId, seatIds, studentCount = 0, customer }) {
  try {
    return await db.transaction(async (client) => {
      const { rows: [screening] } = await client.query(`
        SELECT to_char(starts_at, 'YYYY-MM-DD HH24:MI') AS starts_at,
               starts_at > LOCALTIMESTAMP + make_interval(mins => $2) AS is_open
          FROM screenings
         WHERE id = $1
           FOR SHARE
      `, [screeningId, BOOKING_CLOSE_MINUTES]);
      if (!screening) throw new BookingError('Сеанс не знайдено.');
      if (!screening.is_open) {
        throw new BookingError(`Онлайн-бронювання закривається за ${BOOKING_CLOSE_MINUTES} хвилин до початку сеансу. Квитки можна придбати в касі.`);
      }

      const { rows: seats } = await client.query(`
        SELECT se.id, ROUND(s.base_price * st.price_multiplier) AS price
          FROM screenings s
          JOIN seats      se ON se.hall_id = s.hall_id
          JOIN seat_types st ON st.code = se.seat_type
         WHERE s.id = $1 AND se.id = ANY ($2::int[])
         ORDER BY se.row_num, se.seat_num
      `, [screeningId, seatIds]);
      if (seats.length !== seatIds.length) {
        throw new BookingError('Обране місце не належить залу цього сеансу.');
      }

      const { rows: discounts } = await client.query('SELECT * FROM discounts WHERE is_active');
      const tickets = priceTickets({ seats, startsAt: screening.starts_at, studentCount, discounts });

      const { rows: [{ id: customerId }] } = await client.query(`
        INSERT INTO customers (full_name, email, phone)
        VALUES ($1, $2, $3)
        ON CONFLICT (email) DO UPDATE
          SET full_name = CASE WHEN customers.password_hash IS NULL THEN EXCLUDED.full_name ELSE customers.full_name END,
              phone     = CASE WHEN customers.password_hash IS NULL THEN COALESCE(EXCLUDED.phone, customers.phone)
                               ELSE COALESCE(customers.phone, EXCLUDED.phone) END
        RETURNING id
      `, [customer.fullName, customer.email, customer.phone]);

      const code = generateBookingCode();
      const { rows: [{ id: bookingId }] } = await client.query(`
        INSERT INTO bookings (code, screening_id, customer_id) VALUES ($1, $2, $3) RETURNING id
      `, [code, screeningId, customerId]);

      await client.query(`
        INSERT INTO tickets (booking_id, screening_id, seat_id, full_price, price, discount_code)
        SELECT $1, $2, x.seat_id, x.full_price, x.price, x.discount_code
          FROM unnest($3::int[], $4::numeric[], $5::numeric[], $6::varchar[])
               AS x (seat_id, full_price, price, discount_code)
      `, [
        bookingId, screeningId,
        tickets.map((t) => t.seat_id), tickets.map((t) => t.full_price),
        tickets.map((t) => t.price), tickets.map((t) => t.discount_code),
      ]);

      return code;
    });
  } catch (err) {
    if (err.code === UNIQUE_VIOLATION && err.constraint === 'uq_tickets_screening_seat') {
      throw new BookingError('Деякі з обраних місць щойно зайняли. Оберіть, будь ласка, інші.');
    }
    throw err;
  }
}

async function findByCode(code) {
  const { rows } = await db.query(`
    SELECT b.id, b.code, b.status,
           to_char(b.created_at, 'YYYY-MM-DD HH24:MI') AS created_at,
           c.id AS customer_id, c.full_name, c.email, c.phone,
           s.id AS screening_id, to_char(s.starts_at, 'YYYY-MM-DD HH24:MI') AS starts_at, s.format,
           s.starts_at <= LOCALTIMESTAMP AS started,
           (b.status = 'booked' AND s.starts_at > LOCALTIMESTAMP) AS can_cancel,
           h.name AS hall_name,
           m.id AS movie_id, m.title, m.age_rating, m.duration_min,
           (SELECT SUM(t.price) FROM tickets t WHERE t.booking_id = b.id)      AS total,
           (SELECT SUM(t.full_price) FROM tickets t WHERE t.booking_id = b.id) AS full_total
      FROM bookings   b
      JOIN customers  c ON c.id = b.customer_id
      JOIN screenings s ON s.id = b.screening_id
      JOIN halls      h ON h.id = s.hall_id
      JOIN movies     m ON m.id = s.movie_id
     WHERE b.code = $1
  `, [code]);

  const booking = rows[0];
  if (!booking) return null;

  const { rows: tickets } = await db.query(`
    SELECT se.row_num, se.seat_num, st.name AS seat_type_name,
           t.full_price, t.price, d.name AS discount_name
      FROM tickets t
      JOIN seats      se ON se.id = t.seat_id
      JOIN seat_types st ON st.code = se.seat_type
      LEFT JOIN discounts d ON d.code = t.discount_code
     WHERE t.booking_id = $1
     ORDER BY se.row_num, se.seat_num
  `, [booking.id]);

  return { ...booking, tickets };
}

async function findByCodeAndEmail(code, email) {
  const { rows } = await db.query(`
    SELECT b.id, b.code
      FROM bookings b JOIN customers c ON c.id = b.customer_id
     WHERE b.code = $1 AND lower(c.email) = lower($2)
  `, [code, email]);
  return rows[0] ?? null;
}

async function cancelByCustomer(code, { email = null, customerId = null }) {
  return db.transaction(async (client) => {
    const { rows } = await client.query(`
      SELECT b.id, b.status, s.starts_at > LOCALTIMESTAMP AS upcoming
        FROM bookings b
        JOIN customers  c ON c.id = b.customer_id
        JOIN screenings s ON s.id = b.screening_id
       WHERE b.code = $1
         AND (($2::text IS NOT NULL AND lower(c.email) = lower($2)) OR ($3::int IS NOT NULL AND c.id = $3))
         FOR UPDATE OF b
    `, [code, email, customerId]);
    const booking = rows[0];
    if (!booking) throw new UserError(customerId ? 'Це бронювання не належить вашому обліковому запису.' : 'Пошта не збігається з поштою бронювання.');
    if (booking.status === 'cancelled') throw new UserError('Це бронювання вже скасоване.');
    if (booking.status === 'paid') throw new UserError('Оплачене бронювання можна повернути лише в касі кінотеатру.');
    if (!booking.upcoming) throw new UserError('Сеанс уже розпочався, скасування неможливе.');

    await client.query(`UPDATE bookings SET status = 'cancelled' WHERE id = $1`, [booking.id]);
    await client.query('DELETE FROM tickets WHERE booking_id = $1', [booking.id]);
    return booking.id;
  });
}

async function cancelExpired() {
  const { rows } = await db.query('SELECT * FROM cancel_unpaid_bookings($1::int)', [BOOKING_CLOSE_MINUTES]);
  return rows.map((r) => ({ id: r.cancelled_id, code: r.cancelled_code }));
}

const PAGE_SIZE = 25;

async function listForAdmin({ q = null, status = null, page = 1 }) {
  const { rows } = await db.query(`
    SELECT b.id, b.code, b.status,
           to_char(b.created_at, 'YYYY-MM-DD HH24:MI') AS created_at,
           c.full_name, c.email,
           m.title,
           to_char(s.starts_at, 'YYYY-MM-DD HH24:MI') AS starts_at,
           h.name AS hall_name,
           (SELECT COUNT(*) FROM tickets t WHERE t.booking_id = b.id) AS seats,
           (SELECT COALESCE(SUM(t.price), 0) FROM tickets t WHERE t.booking_id = b.id) AS total,
           COUNT(*) OVER () AS total_count
      FROM bookings   b
      JOIN customers  c ON c.id = b.customer_id
      JOIN screenings s ON s.id = b.screening_id
      JOIN movies     m ON m.id = s.movie_id
      JOIN halls      h ON h.id = s.hall_id
     WHERE ($1::text IS NULL
            OR b.code ILIKE '%' || $1 || '%'
            OR c.email ILIKE '%' || $1 || '%'
            OR c.full_name ILIKE '%' || $1 || '%')
       AND ($2::text IS NULL OR b.status = $2)
     ORDER BY b.id DESC
     LIMIT $3 OFFSET $4
  `, [q && escapeLike(q), status, PAGE_SIZE, (page - 1) * PAGE_SIZE]);

  const total = rows[0]?.total_count ?? 0;
  return { rows, total, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)) };
}

async function markPaid(id) {
  const { rows } = await db.query(
    `UPDATE bookings SET status = 'paid' WHERE id = $1 AND status = 'booked' RETURNING code`, [id]);
  if (rows.length === 0) throw new UserError('Оплатити можна лише активне неоплачене бронювання.');
  return rows[0].code;
}

async function cancel(id) {
  return db.transaction(async (client) => {
    const { rows } = await client.query(
      `UPDATE bookings SET status = 'cancelled' WHERE id = $1 AND status <> 'cancelled' RETURNING code`, [id]);
    if (rows.length === 0) throw new UserError('Бронювання вже скасоване.');
    await client.query('DELETE FROM tickets WHERE booking_id = $1', [id]);
    return rows[0].code;
  });
}

module.exports = {
  create, findByCode, findByCodeAndEmail, cancelByCustomer, cancelExpired,
  BookingError, listForAdmin, markPaid, cancel,
};
