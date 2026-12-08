const db = require('../db');

const PAGE_SIZE = 40;

async function log(userId, action, { entity = null, entityId = null, details = {} } = {}) {
  try {
    await db.query(`
      INSERT INTO audit_log (user_id, action, entity, entity_id, details)
      VALUES ($1, $2, $3, $4, $5)
    `, [userId, action, entity, entityId, JSON.stringify(details)]);
  } catch (err) {
    console.error('Не вдалося записати в журнал дій:', err.message);
  }
}

async function list({ userId = null, page = 1 }) {
  const { rows } = await db.query(`
    SELECT a.id, a.action, a.entity, a.entity_id, a.details,
           to_char(a.created_at, 'YYYY-MM-DD HH24:MI:SS') AS created_at,
           u.full_name, u.role,
           COUNT(*) OVER () AS total_count
      FROM audit_log a
      LEFT JOIN staff_users u ON u.id = a.user_id
     WHERE ($1::int IS NULL OR a.user_id = $1)
     ORDER BY a.id DESC
     LIMIT $2 OFFSET $3
  `, [userId, PAGE_SIZE, (page - 1) * PAGE_SIZE]);
  const total = rows[0]?.total_count ?? 0;
  return { rows, total, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)) };
}

module.exports = { log, list };
