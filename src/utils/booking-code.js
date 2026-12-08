const crypto = require('crypto');

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateBookingCode(random) {
  let code = '';
  for (let i = 0; i < 6; i++) {
    const n = random ? Math.floor(random() * ALPHABET.length) : crypto.randomInt(ALPHABET.length);
    code += ALPHABET[n];
  }
  return `LM-${code}`;
}

module.exports = { generateBookingCode };
