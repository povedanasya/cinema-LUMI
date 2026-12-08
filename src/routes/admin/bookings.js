const express = require('express');

const Bookings = require('../../models/bookings');
const { UserError } = require('../../utils/sql');
const Audit = require('../../models/audit');
const { toInt } = require('./validators');

const router = express.Router();

const STATUSES = ['booked', 'paid', 'cancelled'];

function backUrl(value, ok) {
  const base = typeof value === 'string' && value.startsWith('/admin/bookings') ? value : '/admin/bookings';
  const clean = base.replace(/([?&])ok=[^&]*&?/, '$1').replace(/[?&]$/, '');
  return `${clean}${clean.includes('?') ? '&' : '?'}ok=${ok}`;
}

router.get('/', async (req, res) => {
  const q = typeof req.query.q === 'string' && req.query.q.trim() ? req.query.q.trim().slice(0, 100) : null;
  const status = STATUSES.includes(req.query.status) ? req.query.status : null;
  const page = Math.max(1, toInt(req.query.page) ?? 1);

  const result = await Bookings.listForAdmin({ q, status, page });

  res.render('admin/bookings', {
    title: 'Бронювання',
    ...result,
    q: q ?? '',
    status,
    page,
    error: null,
  });
});

for (const [action, fn, ok] of [['pay', Bookings.markPaid, 'paid'], ['cancel', Bookings.cancel, 'cancelled']]) {
  router.post(`/:id/${action}`, async (req, res, next) => {
    const id = toInt(req.params.id);
    if (!id) return next('route');
    try {
      const code = await fn(id);
      await Audit.log(req.staff.id, `booking.${action}`, { entity: 'booking', entityId: id, details: { code } });
      res.redirect(303, backUrl(req.body.back, ok));
    } catch (err) {
      if (!(err instanceof UserError)) throw err;
      const result = await Bookings.listForAdmin({});
      res.status(409).render('admin/bookings', {
        title: 'Бронювання', ...result, q: '', status: null, page: 1, error: err.message,
      });
    }
  });
}

module.exports = router;
