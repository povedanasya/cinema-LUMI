const express = require('express');

const Bookings = require('../models/bookings');
const Audit = require('../models/audit');
const { UserError } = require('../utils/sql');
const { BOOKING_CLOSE_MINUTES } = require('../config');

const router = express.Router();

const CODE_PATTERN = /^LM-[A-Z0-9]{6}$/;
const normalizeCode = (value) => String(value ?? '').trim().toUpperCase();
const normalizeEmail = (value) => String(value ?? '').trim().slice(0, 254);

router.get('/', (req, res) => {
  res.render('pages/find-booking', { title: 'Моє бронювання', error: null, values: { code: '', email: '' } });
});

router.post('/find', async (req, res) => {
  const values = { code: normalizeCode(req.body.code), email: normalizeEmail(req.body.email) };
  const booking = CODE_PATTERN.test(values.code) && values.email
    ? await Bookings.findByCodeAndEmail(values.code, values.email)
    : null;

  if (!booking) {
    return res.status(404).render('pages/find-booking', {
      title: 'Моє бронювання',
      error: 'Бронювання з таким кодом і поштою не знайдено. Перевірте код (на кшталт LM-7F3A2C) і пошту.',
      values,
    });
  }
  res.redirect(303, `/bookings/${booking.code}`);
});

async function renderBooking(res, code, { status = 200, isNew = false, justCancelled = false, cancelError = null } = {}) {
  const booking = await Bookings.findByCode(code);
  if (!booking) return false;
  res.status(status).render('pages/booking', {
    title: `Бронювання ${booking.code}`,
    booking,
    isOwner: Boolean(res.locals.customer && res.locals.customer.id === booking.customer_id),
    isNew,
    justCancelled,
    cancelError,
    closeMinutes: BOOKING_CLOSE_MINUTES,
  });
  return true;
}

router.get('/:code', async (req, res, next) => {
  const code = normalizeCode(req.params.code);
  if (!CODE_PATTERN.test(code)) return next();
  const found = await renderBooking(res, code, {
    isNew: req.query.new === '1',
    justCancelled: req.query.cancelled === '1',
  });
  if (!found) next();
});

router.post('/:code/cancel', async (req, res, next) => {
  const code = normalizeCode(req.params.code);
  if (!CODE_PATTERN.test(code)) return next();

  const email = normalizeEmail(req.body.email);
  try {
    const bookingId = await Bookings.cancelByCustomer(code, email
      ? { email }
      : { customerId: req.customer?.id ?? null });
    await Audit.log(null, 'booking.cancel_by_customer', { entity: 'booking', entityId: bookingId, details: { code } });
    res.redirect(303, `/bookings/${code}?cancelled=1`);
  } catch (err) {
    if (!(err instanceof UserError)) throw err;
    const found = await renderBooking(res, code, { status: 400, cancelError: err.message });
    if (!found) next();
  }
});

module.exports = router;
