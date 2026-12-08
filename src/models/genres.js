const db = require('../db');

async function findAll() {
  const { rows } = await db.query(`
    SELECT g.id, g.name, COUNT(mg.movie_id) AS movie_count
      FROM genres g
      LEFT JOIN movie_genres mg ON mg.genre_id = g.id
     GROUP BY g.id, g.name
    HAVING COUNT(mg.movie_id) > 0
     ORDER BY g.name
  `);
  return rows;
}

async function listOptions() {
  const { rows } = await db.query('SELECT id, name FROM genres ORDER BY name');
  return rows;
}

module.exports = { findAll, listOptions };
