const express = require('express');

const Customers = require('../models/customers');
const Bookings = require('../models/bookings');
const Audit = require('../models/audit');
const { requireCustomer, startSession, endSession } = require('../middleware/customer-auth');
const { verifyPassword, verifyAgainstDummy, checkStrength } = require('../auth/password');
const { UserError } = require('../utils/sql');

const router = express.Router();

const CODE_PATTERN = /^LM-[A-Z0-9]{6}$/;
const LOGIN_ERROR = 'Неправильна пошта або пароль.';

function safeNext(value) {
  return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') && !value.startsWith('/account/log')
    ? value : '/account';
}

const clean = (v, max) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);

function validateProfile(body) {
  const errors = {};
  const data = { fullName: clean(body.fullName, 120), phone: clean(body.phone, 30) || null };
  if (data.fullName.length < 2 || data.fullName.length > 100) errors.fullName = 'Вкажіть ім’я (від 2 до 100 символів).';
  if (data.phone && !/^\+?[\d\s()-]{7,20}$/.test(data.phone)) errors.phone = 'Вкажіть телефон у форматі +380...';
  return { data, errors };
}

router.get('/login', (req, res) => {
  if (req.customer) return res.redirect('/account');
  res.render('pages/account-login', { title: 'Вхід', error: null, email: '', next: safeNext(req.query.next) });
});

router.post('/login', async (req, res) => {
  const email = clean(req.body.email, 254).toLowerCase();
  const password = String(req.body.password ?? '').slice(0, 200);
  const next = safeNext(req.body.next);
  const fail = (error, status = 401) => res.status(status).render('pages/account-login', { title: 'Вхід', error, email, next });

  const customer = email ? await Customers.findForLogin(email) : null;
  if (!customer) {
    await verifyAgainstDummy(password);
    return fail(LOGIN_ERROR);
  }
  if (customer.locked) return fail(`Забагато невдалих спроб. Спробуйте через ${Customers.LOCK_MINUTES} хвилин.`, 429);
  if (!(await verifyPassword(password, customer.password_hash))) {
    await Customers.registerFailure(customer.id);
    return fail(LOGIN_ERROR);
  }

  await Customers.registerSuccess(customer.id);
  await startSession(req, res, customer.id);
  res.redirect(303, next);
});

router.post('/logout', async (req, res) => {
  await endSession(req, res);
  res.redirect(303, '/');
});

function renderRegister(res, { values = {}, errors = {}, needClaim = false, status = 200 } = {}) {
  res.status(status).render('pages/account-register', {
    title: 'Реєстрація',
    values: { fullName: '', email: '', phone: '', claimCode: '', ...values },
    errors,
    needClaim,
  });
}

router.get('/register', (req, res) => {
  if (req.customer) return res.redirect('/account');
  renderRegister(res);
});

router.post('/register', async (req, res) => {
  const { data, errors } = validateProfile(req.body);
  const email = clean(req.body.email, 254).toLowerCase();
  const password = String(req.body.password ?? '');
  const claimCode = clean(req.body.claimCode, 12).toUpperCase();
  const values = { ...data, email, claimCode };

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) errors.email = 'Вкажіть коректну пошту.';
  const weak = checkStrength(password);
  if (weak) errors.password = weak;
  else if (password !== String(req.body.repeat ?? '')) errors.repeat = 'Паролі не збігаються.';
  if (claimCode && !CODE_PATTERN.test(claimCode)) errors.claimCode = 'Код має вигляд LM-XXXXXX.';

  if (Object.keys(errors).length) {
    return renderRegister(res, { values, errors, needClaim: Boolean(claimCode), status: 400 });
  }

  try {
    const id = await Customers.register({ ...data, email, password, claimCode: claimCode || null });
    await startSession(req, res, id);
    res.redirect(303, '/account?welcome=1');
  } catch (err) {
    if (err instanceof Customers.ClaimRequiredError) {
      return renderRegister(res, { values, errors: { claimCode: err.message }, needClaim: true, status: 409 });
    }
    if (!(err instanceof UserError)) throw err;
    renderRegister(res, { values, errors: { email: err.message }, status: 409 });
  }
});

const NOTICES = {
  welcome: 'Вітаємо в LUMI! Тепер усі ваші бронювання й оцінки зберігаються тут.',
  profile: 'Профіль оновлено.',
  password: 'Пароль змінено. На інших пристроях потрібно буде увійти знову.',
  cancelled: 'Бронювання скасовано, місця повернулися в продаж.',
};

async function renderAccount(res, req, { errors = {}, profileValues = null, status = 200 } = {}) {
  const [bookings, reviews, stats] = await Promise.all([
    Customers.bookings(req.customer.id),
    Customers.reviews(req.customer.id),
    Customers.stats(req.customer.id),
  ]);
  const okKey = Object.keys(NOTICES).find((k) => req.query[k] === '1');
  res.status(status).render('pages/account', {
    title: 'Мій кабінет',
    bookings,
    reviews,
    stats,
    errors,
    profile: profileValues ?? { fullName: req.customer.full_name, phone: req.customer.phone ?? '' },
    notice: okKey ? NOTICES[okKey] : null,
  });
}

router.get('/', requireCustomer, async (req, res) => {
  await renderAccount(res, req);
});

router.post('/profile', requireCustomer, async (req, res) => {
  const { data, errors } = validateProfile(req.body);
  if (Object.keys(errors).length) {
    return renderAccount(res, req, { errors, profileValues: { fullName: data.fullName, phone: data.phone ?? '' }, status: 400 });
  }
  await Customers.updateProfile(req.customer.id, data);
  res.redirect(303, '/account?profile=1#profile');
});

router.post('/password', requireCustomer, async (req, res) => {
  const current = String(req.body.current ?? '');
  const next = String(req.body.password ?? '');
  const errors = {};
  const weak = checkStrength(next);
  if (weak) errors.password = weak;
  else if (next !== String(req.body.repeat ?? '')) errors.repeat = 'Паролі не збігаються.';

  if (!Object.keys(errors).length) {
    try {
      await Customers.changePassword(req.customer.id, current, next, req.customerTokenHash);
      return res.redirect(303, '/account?password=1#security');
    } catch (err) {
      if (!(err instanceof UserError)) throw err;
      errors.current = err.message;
    }
  }
  await renderAccount(res, req, { errors, status: 400 });
});

router.post('/bookings/:code/cancel', requireCustomer, async (req, res, next) => {
  const code = String(req.params.code).toUpperCase();
  if (!CODE_PATTERN.test(code)) return next('route');
  try {
    const bookingId = await Bookings.cancelByCustomer(code, { customerId: req.customer.id });
    await Audit.log(null, 'booking.cancel_by_customer', { entity: 'booking', entityId: bookingId, details: { code, via: 'account' } });
    res.redirect(303, '/account?cancelled=1');
  } catch (err) {
    if (!(err instanceof UserError)) throw err;
    await renderAccount(res, req, { errors: { bookings: err.message }, status: 400 });
  }
});

module.exports = router;
