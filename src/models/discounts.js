const db = require('../db');

const ORDER = `ORDER BY CASE rule_type WHEN 'morning' THEN 1 WHEN 'group' THEN 2 ELSE 3 END`;

async function listAll() {
  const { rows } = await db.query(`SELECT * FROM discounts ${ORDER}`);
  return rows;
}

async function listActive() {
  const { rows } = await db.query(`SELECT * FROM discounts WHERE is_active ${ORDER}`);
  return rows;
}

async function findByCode(code) {
  const { rows } = await db.query('SELECT * FROM discounts WHERE code = $1', [code]);
  return rows[0] ?? null;
}

async function update(code, { percent, max_start_hour, min_seats, description, is_active }) {
  await db.query(`
    UPDATE discounts
       SET percent = $2,
           max_start_hour = CASE WHEN rule_type = 'morning' THEN $3::smallint END,
           min_seats      = CASE WHEN rule_type = 'group'   THEN $4::smallint END,
           description = $5,
           is_active = $6
     WHERE code = $1
  `, [code, percent, max_start_hour, min_seats, description, is_active]);
}

function conditionLabel(d) {
  if (d.rule_type === 'morning') return `сеанси до ${String(d.max_start_hour).padStart(2, '0')}:00`;
  if (d.rule_type === 'group') return `від ${d.min_seats} місць`;
  return 'з посвідченням у касі';
}

module.exports = { listAll, listActive, findByCode, update, conditionLabel };
