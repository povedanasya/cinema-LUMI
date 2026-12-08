const express = require('express');

const Reviews = require('../../models/reviews');
const Audit = require('../../models/audit');
const { toInt } = require('./validators');

const router = express.Router();

const FILTERS = { visible: false, hidden: true };

router.get('/', async (req, res) => {
  const filter = Object.hasOwn(FILTERS, req.query.show) ? req.query.show : null;
  const page = Math.max(1, toInt(req.query.page) ?? 1);
  const result = await Reviews.listForAdmin({ hidden: filter ? FILTERS[filter] : null, page });
  res.render('admin/reviews', { title: 'Відгуки', ...result, filter, page });
});

for (const [action, hidden] of [['hide', true], ['show', false]]) {
  router.post(`/:id/${action}`, async (req, res, next) => {
    const id = toInt(req.params.id);
    const review = id && (await Reviews.setHidden(id, hidden));
    if (!review) return next('route');
    await Audit.log(req.staff.id, `review.${action}`, { entity: 'review', entityId: id, details: { movie_id: review.movie_id } });
    const back = typeof req.body.back === 'string' && req.body.back.startsWith('/admin/reviews') ? req.body.back : '/admin/reviews';
    res.redirect(303, back);
  });
}

module.exports = router;
