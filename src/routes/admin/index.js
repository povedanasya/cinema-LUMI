const express = require('express');

const { loadStaff, requireStaff, requirePermission, startSession, endSession } = require('../../middleware/admin-auth');
const { verifyPassword, verifyAgainstDummy, checkStrength } = require('../../auth/password');
const { ROLES } = require('../../auth/roles');
const Staff = require('../../models/staff');
const Audit = require('../../models/audit');
const Stats = require('../../models/stats');
const Screenings = require('../../models/screenings');
const { UserError } = require('../../utils/sql');
const { nowString, todayString } = require('../../utils/format');

const router = express.Router();

const NOTICES = {
  created: 'Збережено.',
  updated: 'Зміни збережено.',
  deleted: 'Видалено.',
  paid: 'Бронювання позначено як оплачене.',
  cancelled: 'Бронювання скасовано, місця звільнено.',
  password: 'Пароль змінено. Інші ваші сесії завершено.',
};

router.use(loadStaff);
router.use((req, res, next) => {
  res.locals.notice = NOTICES[req.query.ok] ?? null;
  res.locals.bodyClass = 'admin';
  res.locals.roleNames = ROLES;
  next();
});

function safeNext(value) {
  return typeof value === 'string' && value.startsWith('/admin') && !value.startsWith('//') ? value : '/admin';
}

const LOGIN_ERROR = 'Неправильна пошта або пароль.';

function renderLogin(res, { error = null, next = '/admin', email = '', status = 200 } = {}) {
  res.status(status).render('admin/login', { title: 'Вхід для персоналу', error, next, email });
}

router.get('/login', (req, res) => {
  if (req.staff) return res.redirect('/admin');
  renderLogin(res, { next: safeNext(req.query.next) });
});

router.post('/login', async (req, res) => {
  const email = String(req.body.email ?? '').trim().slice(0, 254);
  const password = String(req.body.password ?? '').slice(0, 200);
  const next = safeNext(req.body.next);
  const fail = (error, status = 401) => renderLogin(res, { error, next, email, status });

  const user = email ? await Staff.findForLogin(email) : null;

  if (!user || !user.is_active) {
    await verifyAgainstDummy(password);
    return fail(LOGIN_ERROR);
  }
  if (user.locked) {
    return fail(`Забагато невдалих спроб. Вхід тимчасово заблоковано на ${Staff.LOCK_MINUTES} хвилин.`, 429);
  }
  if (!(await verifyPassword(password, user.password_hash))) {
    await Staff.registerFailure(user.id);
    await Audit.log(user.id, 'auth.login_failed', { details: { ip: req.ip } });
    return fail(LOGIN_ERROR);
  }

  await Staff.registerSuccess(user.id);
  await startSession(req, res, user.id);
  await Audit.log(user.id, 'auth.login', { details: { ip: req.ip } });
  res.redirect(303, next);
});

router.post('/logout', async (req, res) => {
  if (req.staff) await Audit.log(req.staff.id, 'auth.logout');
  await endSession(req, res);
  res.redirect(303, '/admin/login');
});

router.use(requireStaff);

router.get('/', requirePermission('dashboard'), async (req, res) => {
  const today = todayString();
  const [stats, screenings] = await Promise.all([
    Stats.getDashboard(today, nowString()),
    Screenings.listForAdmin({ date: today }),
  ]);
  res.render('admin/dashboard', { title: 'Огляд', stats, screenings, today });
});

router.get('/account', (req, res) => {
  res.render('admin/account', { title: 'Мій обліковий запис', errors: {} });
});

router.post('/account/password', async (req, res) => {
  const current = String(req.body.current_password ?? '');
  const next = String(req.body.new_password ?? '');
  const repeat = String(req.body.repeat_password ?? '');
  const errors = {};

  const weak = checkStrength(next);
  if (weak) errors.new_password = weak;
  else if (next !== repeat) errors.repeat_password = 'Паролі не збігаються.';
  else if (next === current) errors.new_password = 'Новий пароль має відрізнятися від поточного.';

  if (!Object.keys(errors).length) {
    try {
      await Staff.changeOwnPassword(req.staff.id, current, next, req.sessionTokenHash);
      await Audit.log(req.staff.id, 'auth.password_changed');
      return res.redirect(303, '/admin/account?ok=password');
    } catch (err) {
      if (!(err instanceof UserError)) throw err;
      errors.current_password = err.message;
    }
  }
  res.status(400).render('admin/account', { title: 'Мій обліковий запис', errors });
});

router.use('/movies', requirePermission('movies'), require('./movies'));
router.use('/screenings', requirePermission('screenings.view'), require('./screenings'));
router.use('/bookings', requirePermission('bookings'), require('./bookings'));
router.use('/reports', requirePermission('reports'), require('./reports'));
router.use('/discounts', requirePermission('discounts'), require('./discounts'));
router.use('/reviews', requirePermission('reviews'), require('./reviews'));
router.use('/staff', requirePermission('staff'), require('./staff'));
router.use('/audit', requirePermission('audit'), require('./audit'));

module.exports = router;
