const express = require('express');

const Movies = require('../models/movies');
const Genres = require('../models/genres');
const Reviews = require('../models/reviews');
const Discounts = require('../models/discounts');
const { UserError } = require('../utils/sql');
const { nowString } = require('../utils/format');
const { BOOKING_CLOSE_MINUTES } = require('../config');

const router = express.Router();

const CODE_PATTERN = /^LM-[A-Z0-9]{6}$/;

router.get('/', async (req, res) => {
  const genreId = /^\d{1,9}$/.test(req.query.genre ?? '') ? Number(req.query.genre) : null;
  const q = typeof req.query.q === 'string' && req.query.q.trim() ? req.query.q.trim().slice(0, 100) : null;

  const [movies, genres] = await Promise.all([
    Movies.findAll({ now: nowString(), genreId, q }),
    Genres.findAll(),
  ]);

  res.render('pages/movies', {
    title: 'Афіша',
    movies,
    genres,
    selectedGenre: genreId,
    q: q ?? '',
  });
});

async function loadMovie(req, res, next) {
  if (!/^\d{1,9}$/.test(req.params.id)) return next('route');
  req.movie = await Movies.findById(Number(req.params.id));
  if (!req.movie) return next('route');
  next();
}

async function renderMovie(res, movie, { review = {}, reviewErrors = {}, reviewSaved = null, status = 200 } = {}) {
  const customer = res.locals.customer;
  const [schedule, ratings, reviews, discounts, eligible, mine] = await Promise.all([
    Movies.getSchedule(movie.id, nowString()),
    Reviews.summary(movie.id),
    Reviews.latest(movie.id),
    Discounts.listActive(),
    customer ? Reviews.eligibleBooking(customer.id, movie.id) : null,
    customer ? Reviews.mine(customer.id, movie.id) : null,
  ]);
  res.status(status).render('pages/movie', {
    title: movie.title,
    movie,
    schedule,
    ratings,
    reviews,
    review: { code: '', email: '', rating: mine?.rating ?? 0, comment: mine?.comment ?? '', ...review },
    eligible,
    mine,
    reviewErrors,
    reviewSaved,
    closeMinutes: BOOKING_CLOSE_MINUTES,
    morning: discounts.find((d) => d.rule_type === 'morning') ?? null,
  });
}

router.get('/:id', loadMovie, async (req, res) => {
  const code = String(req.query.review ?? '').toUpperCase();
  await renderMovie(res, req.movie, {
    review: { code: CODE_PATTERN.test(code) ? code : '' },
    reviewSaved: req.query.reviewed === '1' ? 'saved' : req.query.reviewed === '2' ? 'updated' : null,
  });
});

router.post('/:id/reviews', loadMovie, async (req, res) => {
  const review = {
    code: String(req.body.code ?? '').trim().toUpperCase(),
    email: String(req.body.email ?? '').trim().slice(0, 254),
    rating: Number(req.body.rating),
    comment: String(req.body.comment ?? '').trim().replace(/\r\n/g, '\n'),
  };
  const errors = {};
  const asCustomer = Boolean(req.customer) && !review.code;
  if (!asCustomer) {
    if (!CODE_PATTERN.test(review.code)) errors.code = 'Вкажіть код бронювання, напр. LM-7F3A2C.';
    if (!review.email) errors.email = 'Вкажіть пошту, на яку оформлено бронювання.';
  }
  if (!Number.isInteger(review.rating) || review.rating < 1 || review.rating > 5) errors.rating = 'Оберіть оцінку від 1 до 5.';
  if (review.comment.length > 1000) errors.comment = 'Відгук задовгий: до 1000 символів.';

  if (!Object.keys(errors).length) {
    try {
      const saved = asCustomer
        ? await Reviews.submitAsCustomer({ movieId: req.movie.id, customerId: req.customer.id, rating: review.rating, comment: review.comment || null })
        : await Reviews.submit({
          movieId: req.movie.id, code: review.code, email: review.email,
          rating: review.rating, comment: review.comment || null,
        });
      return res.redirect(303, `/movies/${req.movie.id}?reviewed=${saved.updated ? 2 : 1}#reviews`);
    } catch (err) {
      if (!(err instanceof UserError)) throw err;
      errors.form = err.message;
    }
  }
  await renderMovie(res, req.movie, { review, reviewErrors: errors, status: 400 });
});

module.exports = router;
