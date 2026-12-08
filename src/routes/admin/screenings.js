const express = require('express');

const Screenings = require('../../models/screenings');
const Movies = require('../../models/movies');
const Stats = require('../../models/stats');
const { UserError } = require('../../utils/sql');
const Audit = require('../../models/audit');
const { requirePermission } = require('../../middleware/admin-auth');

const canEdit = requirePermission('screenings.edit');
const { nowString, todayString } = require('../../utils/format');
const { validateScreening, toInt, FORMATS } = require('./validators');

const router = express.Router();

const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

function shiftDate(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  const next = new Date(y, m - 1, d + n);
  return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`;
}

async function formOptions() {
  const [movies, halls] = await Promise.all([Movies.listOptions(), Stats.getHalls()]);
  return { movies, halls };
}

async function renderForm(res, { screening = null, values, errors = {}, status = 200 }) {
  res.status(status).render('admin/screening-form', {
    title: screening ? 'Редагування сеансу' : 'Новий сеанс',
    screening,
    values,
    errors,
    formats: FORMATS,
    ...(await formOptions()),
  });
}

router.get('/', async (req, res) => {
  const date = isDate(req.query.date) ? req.query.date : todayString();
  const hallId = toInt(req.query.hall);

  const [screenings, halls] = await Promise.all([
    Screenings.listForAdmin({ date, hallId }),
    Stats.getHalls(),
  ]);

  res.render('admin/screenings', {
    title: 'Сеанси',
    screenings,
    halls,
    date,
    hallId,
    prevDate: shiftDate(date, -1),
    nextDate: shiftDate(date, 1),
    error: null,
  });
});

router.get('/new', canEdit, async (req, res) => {
  const date = isDate(req.query.date) ? req.query.date : todayString();
  await renderForm(res, {
    values: { movie_id: null, hall_id: toInt(req.query.hall), date, time: '', format: '2D', base_price: 150 },
  });
});

router.post('/', canEdit, async (req, res) => {
  const { data, errors } = validateScreening(req.body, { ...(await formOptions()), now: nowString() });
  if (Object.keys(errors).length) return renderForm(res, { values: data, errors, status: 400 });

  try {
    const id = await Screenings.create(data);
    await Audit.log(req.staff.id, 'screening.create', { entity: 'screening', entityId: id, details: { date: data.date, time: data.time, hall_id: data.hall_id, movie_id: data.movie_id } });
    res.redirect(303, `/admin/screenings?date=${data.date}&ok=created`);
  } catch (err) {
    if (!(err instanceof UserError)) throw err;
    await renderForm(res, { values: data, errors: { form: err.message }, status: 409 });
  }
});

async function loadScreening(req, res, next) {
  const id = toInt(req.params.id);
  req.screening = id && (await Screenings.findForEdit(id));
  if (!req.screening) return next('route');
  next();
}

router.get('/:id/edit', canEdit, loadScreening, async (req, res) => {
  await renderForm(res, { screening: req.screening, values: req.screening });
});

router.post('/:id', canEdit, loadScreening, async (req, res) => {
  const { data, errors } = validateScreening(req.body, { ...(await formOptions()), now: nowString() });
  if (Object.keys(errors).length) {
    return renderForm(res, { screening: req.screening, values: data, errors, status: 400 });
  }

  try {
    await Screenings.update(req.screening.id, data);
    await Audit.log(req.staff.id, 'screening.update', { entity: 'screening', entityId: req.screening.id, details: { date: data.date, time: data.time, hall_id: data.hall_id, base_price: data.base_price } });
    res.redirect(303, `/admin/screenings?date=${data.date}&ok=updated`);
  } catch (err) {
    if (!(err instanceof UserError)) throw err;
    await renderForm(res, { screening: req.screening, values: data, errors: { form: err.message }, status: 409 });
  }
});

router.post('/:id/delete', canEdit, loadScreening, async (req, res) => {
  const { date } = req.screening;
  try {
    await Screenings.remove(req.screening.id);
    await Audit.log(req.staff.id, 'screening.delete', { entity: 'screening', entityId: req.screening.id, details: { date: req.screening.date, time: req.screening.time } });
    res.redirect(303, `/admin/screenings?date=${date}&ok=deleted`);
  } catch (err) {
    if (!(err instanceof UserError)) throw err;
    await renderForm(res, { screening: req.screening, values: req.screening, errors: { form: err.message }, status: 409 });
  }
});

module.exports = router;
