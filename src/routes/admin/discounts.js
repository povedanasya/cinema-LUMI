const express = require('express');

const Discounts = require('../../models/discounts');
const Audit = require('../../models/audit');

const router = express.Router();

function validate(body, discount) {
  const errors = {};
  const percent = Number(String(body.percent ?? '').replace(',', '.'));
  const data = {
    percent: Math.round(percent * 100) / 100,
    max_start_hour: discount.rule_type === 'morning' ? Number(body.max_start_hour) : null,
    min_seats: discount.rule_type === 'group' ? Number(body.min_seats) : null,
    description: String(body.description ?? '').trim().replace(/\s+/g, ' '),
    is_active: body.is_active === '1',
  };
  if (!Number.isFinite(percent) || percent <= 0 || percent >= 100) errors.percent = 'Від 0 до 100%.';
  if (discount.rule_type === 'morning' && !(Number.isInteger(data.max_start_hour) && data.max_start_hour >= 1 && data.max_start_hour <= 23)) {
    errors.max_start_hour = 'Година від 1 до 23.';
  }
  if (discount.rule_type === 'group' && !(Number.isInteger(data.min_seats) && data.min_seats >= 2 && data.min_seats <= 8)) {
    errors.min_seats = 'Від 2 до 8 місць.';
  }
  if (data.description.length < 5 || data.description.length > 200) errors.description = 'Опис від 5 до 200 символів.';
  return { data, errors };
}

async function render(res, { errors = {}, editing = null, values = null, status = 200 } = {}) {
  res.status(status).render('admin/discounts', {
    title: 'Знижки',
    discounts: await Discounts.listAll(),
    errors,
    editing,
    values,
  });
}

router.get('/', async (req, res) => {
  await render(res);
});

router.post('/:code', async (req, res, next) => {
  const discount = await Discounts.findByCode(String(req.params.code));
  if (!discount) return next('route');

  const { data, errors } = validate(req.body, discount);
  if (Object.keys(errors).length) {
    return render(res, { errors, editing: discount.code, values: data, status: 400 });
  }
  await Discounts.update(discount.code, data);
  await Audit.log(req.staff.id, 'discount.update', {
    entity: 'discount',
    details: { code: discount.code, name: discount.name, percent: [discount.percent, data.percent], is_active: data.is_active },
  });
  res.redirect(303, '/admin/discounts?ok=updated');
});

module.exports = router;
