const path = require('path');
const express = require('express');

const homeRouter = require('./routes/home');
const moviesRouter = require('./routes/movies');
const screeningsRouter = require('./routes/screenings');
const bookingsRouter = require('./routes/bookings');
const adminRouter = require('./routes/admin');
const mediaRouter = require('./routes/media');
const accountRouter = require('./routes/account');
const { loadCustomer } = require('./middleware/customer-auth');
const fmt = require('./utils/format');

const app = express();

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, '..', 'views'));

app.locals.fmt = fmt;

app.use(express.static(path.join(__dirname, '..', 'public')));

app.use(express.urlencoded({ extended: true }));

app.use((req, res, next) => {
  res.locals.appName = 'LUMI';
  res.locals.currentPath = req.path;
  res.locals.year = new Date().getFullYear();
  next();
});

app.use('/media', mediaRouter);
app.use('/admin', adminRouter);

app.use(loadCustomer);
app.use('/', homeRouter);
app.use('/movies', moviesRouter);
app.use('/screenings', screeningsRouter);
app.use('/bookings', bookingsRouter);
app.use('/account', accountRouter);

app.use((req, res) => {
  res.status(404).render('pages/404', { title: 'Сторінку не знайдено' });
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).render('pages/error', {
    title: 'Помилка сервера',
    message: process.env.NODE_ENV === 'production' ? 'Щось пішло не так.' : err.message,
  });
});

module.exports = app;
