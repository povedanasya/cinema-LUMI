const express = require('express');

const Audit = require('../../models/audit');
const Staff = require('../../models/staff');
const { toInt } = require('./validators');

const router = express.Router();

router.get('/', async (req, res) => {
  const userId = toInt(req.query.user);
  const page = Math.max(1, toInt(req.query.page) ?? 1);
  const [result, members] = await Promise.all([Audit.list({ userId, page }), Staff.list()]);

  res.render('admin/audit', { title: 'Журнал дій', ...result, members, userId, page });
});

module.exports = router;
