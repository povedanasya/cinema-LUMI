const db = require('../db');

async function getSummary(now) {
  const { rows } = await db.query(`
    SELECT
      (SELECT COUNT(*) FROM movies) AS movies,
      (SELECT COUNT(*) FROM halls)  AS halls,
      (SELECT COUNT(*) FROM seats)  AS seats,
      (SELECT COUNT(*) FROM screenings WHERE starts_at >= $1) AS upcoming_screenings
  `, [now]);
  return rows[0];
}

async function getHalls() {
  const { rows } = await db.query(`
    SELECT h.id, h.name,
           COUNT(*)                                       AS seats,
           COUNT(*) FILTER (WHERE se.seat_type = 'vip')   AS vip_seats,
           COUNT(DISTINCT se.row_num)                     AS row_count
      FROM halls h
      JOIN seats se ON se.hall_id = h.id
     GROUP BY h.id, h.name
     ORDER BY h.id
  `);
  return rows;
}

async function getDashboard(today, now) {
  const { rows } = await db.query(`
    WITH day_screenings AS (
      SELECT s.id,
             (SELECT COUNT(*) FROM seats se WHERE se.hall_id = s.hall_id) AS capacity
        FROM screenings s
       WHERE s.starts_at::date = $1::date
    )
    SELECT
      (SELECT COUNT(*) FROM day_screenings) AS screenings,
      (SELECT COUNT(*) FROM tickets t WHERE t.screening_id IN (SELECT id FROM day_screenings)) AS tickets,
      (SELECT COALESCE(SUM(capacity), 0) FROM day_screenings) AS capacity,
      (SELECT COALESCE(SUM(t.price), 0)
         FROM tickets t JOIN bookings b ON b.id = t.booking_id
        WHERE b.status = 'paid' AND t.screening_id IN (SELECT id FROM day_screenings)) AS revenue,
      (SELECT COUNT(*)
         FROM bookings b JOIN screenings s ON s.id = b.screening_id
        WHERE b.status = 'booked' AND s.starts_at >= $2) AS pending
  `, [today, now]);
  const d = rows[0];
  return { ...d, occupancy: d.capacity ? Math.round((100 * d.tickets) / d.capacity) : 0 };
}

module.exports = { getSummary, getHalls, getDashboard };
