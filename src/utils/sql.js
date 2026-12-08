const PG = {
  UNIQUE_VIOLATION: '23505',
  FOREIGN_KEY_VIOLATION: '23503',
  CHECK_VIOLATION: '23514',
  EXCLUSION_VIOLATION: '23P01',
};

class UserError extends Error {}

function escapeLike(value) {
  return value.replace(/[\\%_]/g, (ch) => '\\' + ch);
}

module.exports = { PG, UserError, escapeLike };
