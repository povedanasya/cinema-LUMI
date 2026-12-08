const { Pool, types } = require('pg');

types.setTypeParser(types.builtins.NUMERIC, parseFloat);
types.setTypeParser(types.builtins.INT8, (v) => parseInt(v, 10));

const DATABASE_URL = process.env.DATABASE_URL || 'postgres://cinema:cinema@localhost:5432/cinema';

const pool = new Pool({ connectionString: DATABASE_URL });

pool.on('error', (err) => {
  console.error('Неочікувана помилка з’єднання з БД:', err.message);
});

function query(text, params) {
  return pool.query(text, params);
}

async function transaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { pool, query, transaction, DATABASE_URL };
