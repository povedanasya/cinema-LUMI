const db = require('../db');

const PERIOD = `vs.starts_at >= $1::date AND vs.starts_at < $2::date + 1`;

async function summary(from, to) {
  const { rows } = await db.query(`
    WITH s AS (
      SELECT COUNT(*)                 AS screenings,
             COALESCE(SUM(sold), 0)           AS sold,
             COALESCE(SUM(capacity), 0)       AS capacity,
             COALESCE(SUM(revenue_paid), 0)   AS revenue_paid,
             COALESCE(SUM(revenue_booked), 0) AS revenue_booked
        FROM v_screening_stats vs
       WHERE ${PERIOD}
    ),
    b AS (
      SELECT COUNT(*)                                       AS bookings,
             COUNT(*) FILTER (WHERE bk.status = 'cancelled') AS cancelled
        FROM bookings bk
        JOIN screenings vs ON vs.id = bk.screening_id
       WHERE ${PERIOD}
    )
    SELECT s.*, b.*,
           ROUND(100.0 * s.sold / NULLIF(s.capacity, 0), 1)                          AS occupancy,
           ROUND((s.revenue_paid + s.revenue_booked) / NULLIF(s.sold, 0))             AS avg_price,
           ROUND(100.0 * b.cancelled / NULLIF(b.bookings, 0), 1)                      AS cancel_rate
      FROM s, b
  `, [from, to]);
  return rows[0];
}

async function byDay(from, to) {
  const { rows } = await db.query(`
    SELECT to_char(d.day, 'YYYY-MM-DD')               AS day,
           COALESCE(SUM(vs.revenue_paid), 0)          AS paid,
           COALESCE(SUM(vs.revenue_booked), 0)        AS booked,
           COALESCE(SUM(vs.sold), 0)                  AS sold,
           COUNT(vs.screening_id)                     AS screenings
      FROM generate_series($1::date, $2::date, interval '1 day') AS d(day)
      LEFT JOIN v_screening_stats vs ON vs.starts_at::date = d.day::date
     GROUP BY d.day
     ORDER BY d.day
  `, [from, to]);
  return rows;
}

async function topMovies(from, to) {
  const { rows } = await db.query(`
    SELECT m.id, m.title,
           COUNT(*)                                          AS screenings,
           SUM(vs.sold)                                      AS sold,
           ROUND(100.0 * SUM(vs.sold) / SUM(vs.capacity), 1) AS occupancy,
           SUM(vs.revenue_paid + vs.revenue_booked)          AS revenue,
           RANK() OVER (ORDER BY SUM(vs.revenue_paid + vs.revenue_booked) DESC) AS place,
           ROUND(100.0 * SUM(vs.revenue_paid + vs.revenue_booked)
                 / NULLIF(SUM(SUM(vs.revenue_paid + vs.revenue_booked)) OVER (), 0), 1) AS share
      FROM v_screening_stats vs
      JOIN movies m ON m.id = vs.movie_id
     WHERE ${PERIOD}
     GROUP BY m.id, m.title
     ORDER BY place, m.title
  `, [from, to]);
  return rows;
}

async function halls(from, to) {
  const { rows } = await db.query(`
    SELECT h.id, h.name,
           COUNT(vs.screening_id)                                       AS screenings,
           COALESCE(SUM(vs.sold), 0)                                    AS sold,
           COALESCE(SUM(vs.capacity), 0)                                AS capacity,
           COALESCE(ROUND(100.0 * SUM(vs.sold) / NULLIF(SUM(vs.capacity), 0), 1), 0) AS occupancy
      FROM halls h
      LEFT JOIN v_screening_stats vs ON vs.hall_id = h.id AND ${PERIOD}
     GROUP BY h.id, h.name
     ORDER BY h.id
  `, [from, to]);
  return rows;
}

async function byHour(from, to) {
  const { rows } = await db.query(`
    SELECT EXTRACT(HOUR FROM vs.starts_at)::int                    AS hour,
           COUNT(*)                                               AS screenings,
           ROUND(AVG(100.0 * vs.sold / vs.capacity), 1)           AS occupancy
      FROM v_screening_stats vs
     WHERE ${PERIOD}
     GROUP BY 1
     ORDER BY 1
  `, [from, to]);
  return rows;
}

async function seatTypes(from, to) {
  const { rows } = await db.query(`
    SELECT st.code, st.name,
           COALESCE(x.tickets, 0) AS tickets,
           COALESCE(x.revenue, 0) AS revenue
      FROM seat_types st
      LEFT JOIN (
             SELECT se.seat_type, COUNT(*) AS tickets, SUM(t.price) AS revenue
               FROM tickets t
               JOIN seats      se ON se.id = t.seat_id
               JOIN screenings vs ON vs.id = t.screening_id
              WHERE ${PERIOD}
              GROUP BY se.seat_type
           ) x ON x.seat_type = st.code
     ORDER BY st.price_multiplier
  `, [from, to]);
  return rows;
}

async function topCustomers(from, to, limit = 5) {
  const { rows } = await db.query(`
    SELECT c.id, c.full_name, c.email,
           COUNT(DISTINCT bk.id)       AS bookings,
           COUNT(t.id)                 AS tickets,
           COALESCE(SUM(t.price), 0)   AS spent
      FROM customers c
      JOIN bookings bk     ON bk.customer_id = c.id AND bk.status <> 'cancelled'
      JOIN screenings vs   ON vs.id = bk.screening_id
      LEFT JOIN tickets t  ON t.booking_id = bk.id
     WHERE ${PERIOD}
     GROUP BY c.id
     ORDER BY spent DESC, tickets DESC
     LIMIT $3
  `, [from, to, limit]);
  return rows;
}

async function exportRows(from, to) {
  const { rows } = await db.query(`
    SELECT to_char(vs.starts_at, 'YYYY-MM-DD') AS date,
           to_char(vs.starts_at, 'HH24:MI')    AS time,
           m.title, h.name AS hall, vs.format,
           vs.capacity, vs.sold,
           ROUND(100.0 * vs.sold / vs.capacity, 1) AS occupancy,
           vs.revenue_paid, vs.revenue_booked
      FROM v_screening_stats vs
      JOIN movies m ON m.id = vs.movie_id
      JOIN halls  h ON h.id = vs.hall_id
     WHERE ${PERIOD}
     ORDER BY vs.starts_at, h.id
  `, [from, to]);
  return rows;
}

module.exports = { summary, byDay, topMovies, halls, byHour, seatTypes, topCustomers, exportRows };
