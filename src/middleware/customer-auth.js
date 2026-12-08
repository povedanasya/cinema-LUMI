const crypto = require('crypto');

const Customers = require('../models/customers');

const COOKIE = 'lumi_viewer';
const TTL_DAYS = 30;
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

async function startSession(req, res, customerId) {
  const token = crypto.randomBytes(32).toString('base64url');
  await Customers.createSession(customerId, hashToken(token), req.get('user-agent'), TTL_DAYS);
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProduction,
    path: '/',
    maxAge: TTL_DAYS * 24 * 60 * 60 * 1000,
  });
}

async function endSession(req, res) {
  const token = readCookie(req, COOKIE);
  if (token) await Customers.deleteSession(hashToken(token));
  res.clearCookie(COOKIE, { path: '/' });
}

async function loadCustomer(req, res, next) {
  const token = readCookie(req, COOKIE);
  req.customer = token && /^[A-Za-z0-9_-]{43}$/.test(token) ? await Customers.findBySession(hashToken(token)) : null;
  req.customerTokenHash = req.customer ? hashToken(token) : null;
  res.locals.customer = req.customer;
  next();
}

function requireCustomer(req, res, next) {
  if (req.customer) return next();
  res.redirect(`/account/login?next=${encodeURIComponent(req.originalUrl)}`);
}

module.exports = { loadCustomer, requireCustomer, startSession, endSession };
