const express = require('express');

const Screenings = require('../models/screenings');
const Bookings = require('../models/bookings');
const Discounts = require('../models/discounts');
const { minutesUntil } = require('../utils/format');
const { BOOKING_CLOSE_MINUTES, MAX_SEATS } = require('../config');

const router = express.Router();

async function loadScreening(req, res, next) {
  if (!/^\d{1,9}$/.test(req.params.id)) return next('route');
  const screening = await Screenings.findById(Number(req.params.id));
  if (!screening) return next('route');
  req.screening = screening;
  next();
}

function bookingState(screening) {
  const left = minutesUntil(screening.starts_at);
  return { isPast: left < 0, isClosed: left <= BOOKING_CLOSE_MINUTES };
}

async function renderScreening(res, screening, { values = {}, errors = {}, status = 200 } = {}) {
  const [rows, prices, discounts] = await Promise.all([
    Screenings.getSeatMap(screening.id),
    Screenings.getPrices(screening.id),
    Discounts.listActive(),
  ]);

  res.status(status).render('pages/screening', {
    title: `${screening.title} · ${screening.starts_at.slice(11, 16)}`,
    screening,
    rows,
    prices,
    discounts: discounts.map((d) => ({ ...d, condition: Discounts.conditionLabel(d) })),
    ...bookingState(screening),
    closeMinutes: BOOKING_CLOSE_MINUTES,
    maxSeats: MAX_SEATS,
    values: {
      fullName: res.locals.customer?.full_name ?? '',
      email: res.locals.customer?.email ?? '',
      phone: res.locals.customer?.phone ?? '',
      seats: [], students: 0, ...values,
    },
    errors,
  });
}

function validateBooking(body) {
  const errors = {};

  const fullName = String(body.fullName ?? '').trim().replace(/\s+/g, ' ');
  const email = String(body.email ?? '').trim().toLowerCase();
  const phone = String(body.phone ?? '').trim();
  const rawSeats = [].concat(body.seats ?? []);
  const seats = [...new Set(rawSeats.filter((s) => /^\d{1,9}$/.test(s)).map(Number))];
  const studentsRaw = String(body.students ?? '0').trim() || '0';
  const students = /^\d{1,2}$/.test(studentsRaw) ? Number(studentsRaw) : -1;

  if (seats.length === 0) errors.seats = 'Оберіть хоча б одне місце на схемі залу.';
  else if (seats.length > MAX_SEATS) errors.seats = `За одне бронювання можна обрати не більше ${MAX_SEATS} місць.`;

  if (students < 0 || students > Math.max(seats.length, 0)) {
    errors.students = 'Студентських квитків не може бути більше, ніж обраних місць.';
  }

  if (fullName.length < 2) errors.fullName = 'Вкажіть ім’я та прізвище.';
  else if (fullName.length > 100) errors.fullName = 'Занадто довге ім’я.';

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    errors.email = 'Вкажіть коректну електронну пошту.';
  }

  if (phone && !/^\+?[\d\s()-]{7,20}$/.test(phone)) errors.phone = 'Вкажіть телефон у форматі +380...';

  return { data: { fullName, email, phone: phone || null, seats, students: Math.max(0, students) }, errors };
}

router.get('/:id', loadScreening, async (req, res) => {
  await renderScreening(res, req.screening);
});

router.post('/:id/book', loadScreening, async (req, res) => {
  const { screening } = req;

  if (bookingState(screening).isClosed) {
    return renderScreening(res, screening, {
      status: 400,
      errors: { form: `Онлайн-бронювання закривається за ${BOOKING_CLOSE_MINUTES} хвилин до початку сеансу. Квитки можна придбати в касі.` },
    });
  }

  const { data, errors } = validateBooking(req.customer ? { ...req.body, email: req.customer.email } : req.body);
  if (Object.keys(errors).length > 0) {
    return renderScreening(res, screening, { values: data, errors, status: 400 });
  }

  try {
    const code = await Bookings.create({
      screeningId: screening.id,
      seatIds: data.seats,
      studentCount: data.students,
      customer: { fullName: data.fullName, email: data.email, phone: data.phone },
    });
    res.redirect(303, `/bookings/${code}?new=1`);
  } catch (err) {
    if (!(err instanceof Bookings.BookingError)) throw err;
    await renderScreening(res, screening, { values: data, errors: { seats: err.message }, status: 409 });
  }
});

module.exports = router;
