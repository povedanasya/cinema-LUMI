const fs = require('fs');
const path = require('path');

const seed = require('./seed');
const storage = require('../src/storage');

const SCHEMA = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
const POSTERS_DIR = path.join(__dirname, 'posters');

async function seedPosters(pool) {
  try {
    await storage.ensureBucket();
    await storage.clearBucket();
  } catch (err) {
    console.warn('MinIO недоступне, постери не завантажено:', err.message);
    return 0;
  }

  let uploaded = 0;
  for (const movie of seed.MOVIES) {
    const file = ['jpg', 'jpeg', 'png', 'webp']
      .map((ext) => path.join(POSTERS_DIR, `${movie.poster}.${ext}`))
      .find((p) => fs.existsSync(p));
    if (!file) continue;

    try {
      const key = await storage.putImage(fs.readFileSync(file), `seed-${movie.poster}`, { fixedKey: true });
      await pool.query('UPDATE movies SET poster_key = $1 WHERE title = $2', [key, movie.title]);
      uploaded++;
    } catch (err) {
      console.warn(`Постер ${path.basename(file)} не завантажено:`, err.message);
    }
  }
  return uploaded;
}

async function initDatabase(pool) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(SCHEMA);
    await seed(client);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  const posters = await seedPosters(pool);

  const { rows } = await pool.query(`
    SELECT
      (SELECT COUNT(*) FROM movies)     AS movies,
      (SELECT COUNT(*) FROM halls)      AS halls,
      (SELECT COUNT(*) FROM seats)      AS seats,
      (SELECT COUNT(*) FROM screenings) AS screenings,
      (SELECT COUNT(*) FROM bookings)   AS bookings,
      (SELECT COUNT(*) FROM tickets)    AS tickets
  `);
  return { ...rows[0], posters };
}

async function isInitialized(pool) {
  const { rows } = await pool.query(`SELECT to_regclass('public.tickets') IS NOT NULL AS ok`);
  return rows[0].ok;
}

async function ensureDatabase(pool) {
  if (await isInitialized(pool)) return;
  console.log('Таблиць не знайдено, створюю схему й тестові дані...');
  const counts = await initDatabase(pool);
  console.log('Готово:', counts);
}

if (require.main === module) {
  const { pool, DATABASE_URL } = require('../src/db');
  initDatabase(pool)
    .then((counts) => {
      console.log('База даних створена заново:', DATABASE_URL.replace(/:[^:@/]+@/, ':***@'));
      console.table(counts);
    })
    .catch((err) => {
      console.error('Не вдалося створити БД:', err.message);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}

module.exports = { initDatabase, ensureDatabase };
