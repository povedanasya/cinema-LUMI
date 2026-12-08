const express = require('express');

const Staff = require('../../models/staff');
const Audit = require('../../models/audit');
const { ROLES } = require('../../auth/roles');
const { checkStrength } = require('../../auth/password');
const { UserError } = require('../../utils/sql');
const { toInt } = require('./validators');

const router = express.Router();

function validate(body, { isNew }) {
  const errors = {};
  const data = {
    full_name: String(body.full_name ?? '').trim().replace(/\s+/g, ' '),
    email: String(body.email ?? '').trim().toLowerCase(),
    role: String(body.role ?? ''),
    is_active: isNew ? true : body.is_active === '1',
    password: String(body.password ?? ''),
  };

  if (data.full_name.length < 2 || data.full_name.length > 100) errors.full_name = 'Вкажіть ім’я та прізвище.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email) || data.email.length > 254) errors.email = 'Вкажіть коректну пошту.';
  if (!ROLES[data.role]) errors.role = 'Оберіть роль.';
  if (isNew || data.password) {
    const weak = checkStrength(data.password);
    if (weak) errors.password = weak;
  }
  return { data, errors };
}

function renderForm(res, { member = null, values, errors = {}, status = 200 }) {
  res.status(status).render('admin/staff-form', {
    title: member ? `Працівник: ${member.full_name}` : 'Новий працівник',
    member,
    values,
    errors,
    roles: ROLES,
  });
}

router.get('/', async (req, res) => {
  res.render('admin/staff', { title: 'Персонал', members: await Staff.list() });
});

router.get('/new', (req, res) => {
  renderForm(res, { values: { full_name: '', email: '', role: 'cashier', is_active: true } });
});

router.post('/', async (req, res) => {
  const { data, errors } = validate(req.body, { isNew: true });
  if (Object.keys(errors).length) return renderForm(res, { values: data, errors, status: 400 });

  try {
    const id = await Staff.create(data);
    await Audit.log(req.staff.id, 'staff.create', { entity: 'staff', entityId: id, details: { email: data.email, role: data.role } });
    res.redirect(303, '/admin/staff?ok=created');
  } catch (err) {
    if (!(err instanceof UserError)) throw err;
    renderForm(res, { values: data, errors: { email: err.message }, status: 409 });
  }
});

async function loadMember(req, res, next) {
  const id = toInt(req.params.id);
  req.member = id && (await Staff.findById(id));
  if (!req.member) return next('route');
  next();
}

router.get('/:id/edit', loadMember, (req, res) => {
  renderForm(res, { member: req.member, values: req.member });
});

router.post('/:id', loadMember, async (req, res) => {
  const { data, errors } = validate(req.body, { isNew: false });
  if (Object.keys(errors).length) return renderForm(res, { member: req.member, values: data, errors, status: 400 });

  try {
    await Staff.update(req.member.id, data, req.staff.id);
    const changes = {};
    for (const key of ['full_name', 'email', 'role', 'is_active']) {
      if (req.member[key] !== data[key]) changes[key] = [req.member[key], data[key]];
    }
    if (data.password) changes.password = 'reset';
    await Audit.log(req.staff.id, 'staff.update', { entity: 'staff', entityId: req.member.id, details: changes });
    res.redirect(303, '/admin/staff?ok=updated');
  } catch (err) {
    if (!(err instanceof UserError)) throw err;
    renderForm(res, { member: req.member, values: data, errors: { form: err.message }, status: 409 });
  }
});

module.exports = router;
