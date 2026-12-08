const crypto = require('crypto');

const Staff = require('../models/staff');
const { can } = require('../auth/roles');

const COOKIE = 'lumi_staff';
const TTL_HOURS = 8;
const isProduction = process.env.NODE_ENV === 'production';

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

function readCookie(req, name) {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return decodeURIComponent(rest.join('='));
  }
  return null;
}

async function startSession(req, res, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  await Staff.createSession(userId, hashToken(token), req.get('user-agent'), TTL_HOURS);
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'strict',
    secure: isProduction,
    path: '/admin',
    maxAge: TTL_HOURS * 60 * 60 * 1000,
  });
}

async function endSession(req, res) {
  const token = readCookie(req, COOKIE);
  if (token) await Staff.deleteSession(hashToken(token));
  res.clearCookie(COOKIE, { path: '/admin' });
}

async function loadStaff(req, res, next) {
  const token = readCookie(req, COOKIE);
  req.staff = token && /^[A-Za-z0-9_-]{43}$/.test(token) ? await Staff.findBySession(hashToken(token)) : null;
  req.sessionTokenHash = req.staff ? hashToken(token) : null;
  res.locals.staff = req.staff;
  res.locals.can = (permission) => Boolean(req.staff && can(req.staff.role, permission));
  next();
}

function requireStaff(req, res, next) {
  if (req.staff) return next();
  res.redirect(`/admin/login?next=${encodeURIComponent(req.originalUrl)}`);
}

function requirePermission(permission) {
  return (req, res, next) => {
    if (req.staff && can(req.staff.role, permission)) return next();
    res.status(403).render('admin/forbidden', { title: 'Немає доступу' });
  };
}

module.exports = { loadStaff, requireStaff, requirePermission, startSession, endSession };
