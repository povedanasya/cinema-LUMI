const express = require('express');
const multer = require('multer');

const Movies = require('../../models/movies');
const Genres = require('../../models/genres');
const storage = require('../../storage');
const { UserError } = require('../../utils/sql');
const Audit = require('../../models/audit');
const { nowString } = require('../../utils/format');
const { validateMovie, toInt, AGE_RATINGS } = require('./validators');

const router = express.Router();

const MAX_POSTER_MB = 5;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_POSTER_MB * 1024 * 1024, files: 1, fields: 40 },
});

function parseMovieForm(req, res, next) {
  upload.single('poster')(req, res, (err) => {
    if (err) {
      req.uploadError = err.code === 'LIMIT_FILE_SIZE'
        ? `Файл завеликий: максимум ${MAX_POSTER_MB} МБ.`
        : 'Не вдалося прочитати форму з файлом.';
    }
    next();
  });
}

async function readMovieForm(req) {
  const { data, errors } = validateMovie(req.body ?? {}, await Genres.listOptions());
  let poster = null;

  if (req.uploadError) {
    errors.poster = req.uploadError;
  } else if (req.file && req.file.size > 0) {
    if (storage.detectImage(req.file.buffer)) poster = req.file.buffer;
    else errors.poster = 'Підтримуються лише зображення JPG, PNG або WebP.';
  }

  return { data, errors, poster, removePoster: req.body?.remove_poster === '1' };
}

const EMPTY = {
  title: '', original_title: '', description: '', director: '', release_year: new Date().getFullYear(),
  duration_min: '', age_rating: '12+', genre_ids: [], poster_key: null,
};

async function renderForm(res, { movie = null, values, errors = {}, status = 200 }) {
  res.status(status).render('admin/movie-form', {
    title: movie ? `Редагування: ${movie.title}` : 'Новий фільм',
    movie,
    values,
    errors,
    genres: await Genres.listOptions(),
    ageRatings: AGE_RATINGS,
    maxPosterMb: MAX_POSTER_MB,
  });
}

router.get('/', async (req, res) => {
  res.render('admin/movies', {
    title: 'Фільми',
    movies: await Movies.listForAdmin(nowString()),
    error: null,
  });
});

router.get('/new', async (req, res) => {
  await renderForm(res, { values: EMPTY });
});

router.post('/', parseMovieForm, async (req, res) => {
  const { data, errors, poster } = await readMovieForm(req);
  if (Object.keys(errors).length) return renderForm(res, { values: data, errors, status: 400 });

  try {
    const id = await Movies.create(data, { poster });
    await Audit.log(req.staff.id, 'movie.create', { entity: 'movie', entityId: id, details: { title: data.title, poster: Boolean(poster) } });
  } catch (err) {
    if (err.$metadata) {
      return renderForm(res, { values: data, errors: { form: 'Сховище постерів недоступне. Спробуйте пізніше або збережіть фільм без постера.' }, status: 503 });
    }
    throw err;
  }
  res.redirect(303, '/admin/movies?ok=created');
});

async function loadMovie(req, res, next) {
  const id = toInt(req.params.id);
  req.movie = id && (await Movies.findForEdit(id));
  if (!req.movie) return next('route');
  next();
}

router.get('/:id/edit', loadMovie, async (req, res) => {
  await renderForm(res, { movie: req.movie, values: req.movie });
});

router.post('/:id', loadMovie, parseMovieForm, async (req, res) => {
  const { data, errors, poster, removePoster } = await readMovieForm(req);
  const values = { ...data, poster_key: req.movie.poster_key };
  if (Object.keys(errors).length) {
    return renderForm(res, { movie: req.movie, values, errors, status: 400 });
  }

  try {
    await Movies.update(req.movie.id, data, { poster, removePoster });
    await Audit.log(req.staff.id, 'movie.update', { entity: 'movie', entityId: req.movie.id, details: { title: data.title, poster: poster ? 'replaced' : removePoster ? 'removed' : 'kept' } });
    res.redirect(303, '/admin/movies?ok=updated');
  } catch (err) {
    if (err instanceof UserError) {
      return renderForm(res, { movie: req.movie, values, errors: { form: err.message }, status: 409 });
    }
    if (err.$metadata) {
      return renderForm(res, { movie: req.movie, values, errors: { form: 'Сховище постерів недоступне. Спробуйте пізніше.' }, status: 503 });
    }
    throw err;
  }
});

router.post('/:id/delete', loadMovie, async (req, res) => {
  try {
    await Movies.remove(req.movie.id);
    await Audit.log(req.staff.id, 'movie.delete', { entity: 'movie', entityId: req.movie.id, details: { title: req.movie.title } });
    res.redirect(303, '/admin/movies?ok=deleted');
  } catch (err) {
    if (!(err instanceof UserError)) throw err;
    res.status(409).render('admin/movies', {
      title: 'Фільми',
      movies: await Movies.listForAdmin(nowString()),
      error: err.message,
    });
  }
});

module.exports = router;
