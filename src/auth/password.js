const crypto = require('crypto');
const { promisify } = require('util');

const scrypt = promisify(crypto.scrypt);

const PARAMS = { N: 16384, r: 8, p: 1 };
const KEY_LENGTH = 64;
const MIN_LENGTH = 8;

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(password.normalize('NFKC'), salt, KEY_LENGTH, PARAMS);
  return ['scrypt', PARAMS.N, PARAMS.r, PARAMS.p, salt.toString('base64'), hash.toString('base64')].join('$');
}

async function verifyPassword(password, stored) {
  const [algo, N, r, p, saltB64, hashB64] = String(stored).split('$');
  if (algo !== 'scrypt' || !hashB64) return false;
  const expected = Buffer.from(hashB64, 'base64');
  const actual = await scrypt(String(password).normalize('NFKC'), Buffer.from(saltB64, 'base64'), expected.length, {
    N: Number(N), r: Number(r), p: Number(p),
  });
  return crypto.timingSafeEqual(actual, expected);
}

let dummyHash = null;
async function verifyAgainstDummy(password) {
  dummyHash ??= await hashPassword('dummy-password-for-timing');
  await verifyPassword(password, dummyHash);
  return false;
}

function checkStrength(password) {
  if (typeof password !== 'string' || password.length < MIN_LENGTH) return `Пароль має містити щонайменше ${MIN_LENGTH} символів.`;
  if (password.length > 200) return 'Пароль задовгий.';
  if (!/[A-Za-zА-Яа-яЇїІіЄєҐґ]/.test(password) || !/\d/.test(password)) return 'Пароль має містити літери й цифри.';
  return null;
}

module.exports = { hashPassword, verifyPassword, verifyAgainstDummy, checkStrength, MIN_LENGTH };
