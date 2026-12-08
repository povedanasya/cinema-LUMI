const db = require('../db');
const storage = require('../storage');
const { PG, UserError, escapeLike } = require('../utils/sql');

const GENRES_SUBQUERY = `
  (SELECT string_agg(g.name, ', ' ORDER BY g.name)
     FROM movie_genres mg
     JOIN genres g ON g.id = mg.genre_id
    WHERE mg.movie_id = m.id) AS genres
`;

const RATING_JOIN = `
  LEFT JOIN LATERAL (
         SELECT ROUND(AVG(r.rating), 1) AS avg_rating, COUNT(*) AS review_count
           FROM reviews r
          WHERE r.movie_id = m.id AND NOT r.is_hidden
       ) rv ON TRUE
`;

const startsAtText = (column) => `to_char(${column}, 'YYYY-MM-DD HH24:MI')`;

async function findAll({ now, genreId = null, q = null }) {
  const { rows } = await db.query(`
    SELECT m.id, m.title, m.release_year, m.duration_min, m.age_rating, m.poster_key,
           ${GENRES_SUBQUERY},
           ${startsAtText('next.starts_at')} AS next_screening,
           rv.avg_rating, rv.review_count
      FROM movies m
      LEFT JOIN LATERAL (
             SELECT MIN(s.starts_at) AS starts_at
               FROM screenings s
              WHERE s.movie_id = m.id AND s.starts_at >= $1
           ) next ON TRUE
      ${RATING_JOIN}
     WHERE ($2::int IS NULL OR EXISTS (
              SELECT 1 FROM movie_genres mg
               WHERE mg.movie_id = m.id AND mg.genre_id = $2))
       AND ($3::text IS NULL OR m.title ILIKE '%' || $3 || '%' OR m.original_title ILIKE '%' || $3 || '%')
     ORDER BY next.starts_at NULLS LAST, m.title
  `, [now, genreId, q && escapeLike(q)]);
  return rows;
}

async function findById(id) {
  const { rows } = await db.query(`
    SELECT m.*, ${GENRES_SUBQUERY}, rv.avg_rating, rv.review_count
      FROM movies m
      ${RATING_JOIN}
     WHERE m.id = $1
  `, [id]);
  return rows[0] ?? null;
}

async function getSchedule(movieId, now) {
  const { rows } = await db.query(`
    SELECT s.id, ${startsAtText('s.starts_at')} AS starts_at, s.format, s.base_price,
           h.name AS hall_name,
           (SELECT COUNT(*) FROM seats se WHERE se.hall_id = s.hall_id) AS capacity,
           (SELECT COUNT(*) FROM tickets t WHERE t.screening_id = s.id) AS sold
      FROM screenings s
      JOIN halls h ON h.id = s.hall_id
     WHERE s.movie_id = $1 AND s.starts_at >= $2
     ORDER BY s.starts_at
  `, [movieId, now]);

  const days = new Map();
  for (const s of rows) {
    const date = s.starts_at.slice(0, 10);
    if (!days.has(date)) days.set(date, []);
    days.get(date).push({ ...s, free: s.capacity - s.sold });
  }
  return [...days].map(([date, screenings]) => ({ date, screenings }));
}

async function getTodaySchedule(now, today) {
  const { rows } = await db.query(`
    SELECT m.id AS movie_id, m.title, m.age_rating, m.duration_min, m.poster_key,
           ${GENRES_SUBQUERY},
           s.id AS screening_id, ${startsAtText('s.starts_at')} AS starts_at, s.format,
           h.name AS hall_name
      FROM screenings s
      JOIN movies m ON m.id = s.movie_id
      JOIN halls  h ON h.id = s.hall_id
     WHERE s.starts_at >= $1 AND s.starts_at::date = $2::date
     ORDER BY m.title, s.starts_at
  `, [now, today]);

  const movies = new Map();
  for (const row of rows) {
    if (!movies.has(row.movie_id)) {
      movies.set(row.movie_id, {
        id: row.movie_id,
        title: row.title,
        poster_key: row.poster_key,
        age_rating: row.age_rating,
        duration_min: row.duration_min,
        genres: row.genres,
        screenings: [],
      });
    }
    movies.get(row.movie_id).screenings.push({
      id: row.screening_id,
      starts_at: row.starts_at,
      format: row.format,
      hall_name: row.hall_name,
    });
  }
  return [...movies.values()];
}

async function listForAdmin(now) {
  const { rows } = await db.query(`
    SELECT m.id, m.title, m.release_year, m.duration_min, m.age_rating, m.poster_key,
           ${GENRES_SUBQUERY},
           (SELECT COUNT(*) FROM screenings s
             WHERE s.movie_id = m.id AND s.starts_at >= $1) AS upcoming,
           (SELECT COUNT(*) FROM bookings b
              JOIN screenings s ON s.id = b.screening_id
             WHERE s.movie_id = m.id AND b.status <> 'cancelled') AS bookings
      FROM movies m
     ORDER BY m.title
  `, [now]);
  return rows;
}

async function findForEdit(id) {
  const { rows } = await db.query(`
    SELECT m.id, m.title, m.original_title, m.description, m.director, m.release_year,
           m.duration_min, m.age_rating, m.poster_key,
           COALESCE(array_agg(mg.genre_id) FILTER (WHERE mg.genre_id IS NOT NULL), '{}') AS genre_ids
      FROM movies m
      LEFT JOIN movie_genres mg ON mg.movie_id = m.id
     WHERE m.id = $1
     GROUP BY m.id
  `, [id]);
  return rows[0] ?? null;
}

async function saveGenres(client, movieId, genreIds) {
  await client.query('DELETE FROM movie_genres WHERE movie_id = $1', [movieId]);
  await client.query(`
    INSERT INTO movie_genres (movie_id, genre_id)
    SELECT $1, unnest($2::int[])
  `, [movieId, genreIds]);
}

function movieParams(d) {
  return [d.title, d.original_title || null, d.description, d.director, d.release_year, d.duration_min, d.age_rating];
}

async function create(data, { poster = null } = {}) {
  let uploadedKey = null;
  try {
    return await db.transaction(async (client) => {
      const { rows: [{ id }] } = await client.query(`
        INSERT INTO movies (title, original_title, description, director, release_year, duration_min, age_rating)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        RETURNING id
      `, movieParams(data));
      await saveGenres(client, id, data.genre_ids);
      if (poster) {
        uploadedKey = await storage.putImage(poster, `movie-${id}`);
        await client.query('UPDATE movies SET poster_key = $1 WHERE id = $2', [uploadedKey, id]);
      }
      return id;
    });
  } catch (err) {
    if (uploadedKey) await storage.deleteObject(uploadedKey);
    throw err;
  }
}

async function update(id, data, { poster = null, removePoster = false } = {}) {
  let uploadedKey = null;
  let oldKey = null;
  try {
    await db.transaction(async (client) => {
      const { rows: [current] } = await client.query('SELECT poster_key FROM movies WHERE id = $1 FOR UPDATE', [id]);
      oldKey = current?.poster_key ?? null;

      await client.query(`
        UPDATE movies
           SET title = $1, original_title = $2, description = $3, director = $4,
               release_year = $5, duration_min = $6, age_rating = $7
         WHERE id = $8
      `, [...movieParams(data), id]);
      await saveGenres(client, id, data.genre_ids);

      if (poster) {
        uploadedKey = await storage.putImage(poster, `movie-${id}`);
        await client.query('UPDATE movies SET poster_key = $1 WHERE id = $2', [uploadedKey, id]);
      } else if (removePoster) {
        await client.query('UPDATE movies SET poster_key = NULL WHERE id = $1', [id]);
      }
    });
  } catch (err) {
    if (uploadedKey) await storage.deleteObject(uploadedKey);
    if (err.code === PG.EXCLUSION_VIOLATION) {
      throw new UserError('З новою тривалістю деякі сеанси цього фільму перетнуться з іншими сеансами в залі. Спершу перенесіть їх.');
    }
    throw err;
  }
  if (oldKey && (poster || removePoster)) await storage.deleteObject(oldKey);
}

async function remove(id) {
  const posterKey = await db.transaction(async (client) => {
    await client.query('SELECT id FROM screenings WHERE movie_id = $1 FOR UPDATE', [id]);
    const { rows: [{ count }] } = await client.query(`
      SELECT COUNT(*) AS count
        FROM bookings b JOIN screenings s ON s.id = b.screening_id
       WHERE s.movie_id = $1
    `, [id]);
    if (count > 0) {
      throw new UserError('Цей фільм не можна видалити: на його сеанси вже є бронювання.');
    }
    const { rows } = await client.query('DELETE FROM movies WHERE id = $1 RETURNING poster_key', [id]);
    return rows[0]?.poster_key ?? null;
  });
  if (posterKey) await storage.deleteObject(posterKey);
}

async function listOptions() {
  const { rows } = await db.query('SELECT id, title, duration_min FROM movies ORDER BY title');
  return rows;
}

module.exports = {
  findAll, findById, getSchedule, getTodaySchedule,
  listForAdmin, findForEdit, create, update, remove, listOptions,
};
