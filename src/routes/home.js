const express = require('express');

const Movies = require('../models/movies');
const Stats = require('../models/stats');
const { nowString, todayString } = require('../utils/format');

const router = express.Router();

router.get('/', async (req, res) => {
  const now = nowString();

  const [todayMovies, halls] = await Promise.all([
    Movies.getTodaySchedule(now, todayString()),
    Stats.getHalls(),
  ]);

  res.render('pages/home', { title: 'Кіно у правильному світлі', todayMovies, halls });
});

module.exports = router;
