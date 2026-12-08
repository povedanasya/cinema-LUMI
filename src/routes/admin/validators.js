const AGE_RATINGS = ['0+', '6+', '12+', '16+', '18+'];
const FORMATS = ['2D', '3D'];

const str = (v) => String(v ?? '').trim();
const toInt = (v) => (/^\d{1,9}$/.test(str(v)) ? Number(str(v)) : null);
const toIdList = (v) => [...new Set([].concat(v ?? []).map(toInt).filter((n) => n !== null))];

function validateMovie(body, genreOptions) {
  const errors = {};
  const data = {
    title: str(body.title).replace(/\s+/g, ' '),
    original_title: str(body.original_title).replace(/\s+/g, ' '),
    description: str(body.description),
    director: str(body.director).replace(/\s+/g, ' '),
    release_year: toInt(body.release_year),
    duration_min: toInt(body.duration_min),
    age_rating: str(body.age_rating),
    genre_ids: toIdList(body.genres).filter((id) => genreOptions.some((g) => g.id === id)),
  };

  if (!data.title || data.title.length > 200) errors.title = 'Вкажіть назву (до 200 символів).';
  if (data.original_title.length > 200) errors.original_title = 'До 200 символів.';
  if (data.description.length < 10 || data.description.length > 2000) errors.description = 'Опис має містити від 10 до 2000 символів.';
  if (data.director.length < 2 || data.director.length > 100) errors.director = 'Вкажіть режисера.';
  if (!data.release_year || data.release_year < 1895 || data.release_year > 2100) errors.release_year = 'Рік від 1895 до 2100.';
  if (!data.duration_min || data.duration_min < 1 || data.duration_min > 600) errors.duration_min = 'Тривалість від 1 до 600 хвилин.';
  if (!AGE_RATINGS.includes(data.age_rating)) errors.age_rating = 'Оберіть вікове обмеження.';
  if (data.genre_ids.length === 0) errors.genres = 'Оберіть хоча б один жанр.';

  return { data, errors };
}

function isValidDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

function validateScreening(body, { movies, halls, now }) {
  const errors = {};
  const price = Number(str(body.base_price).replace(',', '.'));
  const data = {
    movie_id: toInt(body.movie_id),
    hall_id: toInt(body.hall_id),
    date: str(body.date),
    time: str(body.time).slice(0, 5),
    format: str(body.format),
    base_price: Number.isFinite(price) ? Math.round(price * 100) / 100 : null,
  };

  if (!movies.some((m) => m.id === data.movie_id)) errors.movie_id = 'Оберіть фільм.';
  if (!halls.some((h) => h.id === data.hall_id)) errors.hall_id = 'Оберіть зал.';
  if (!isValidDate(data.date)) errors.date = 'Вкажіть дату.';
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(data.time)) errors.time = 'Вкажіть час у форматі ГГ:ХХ.';
  if (!FORMATS.includes(data.format)) errors.format = 'Оберіть формат.';
  if (!data.base_price || data.base_price < 1 || data.base_price > 10000) errors.base_price = 'Ціна від 1 до 10 000 ₴.';

  if (!errors.date && !errors.time && `${data.date} ${data.time}` < now) {
    errors.time = 'Сеанс не може починатися в минулому.';
  }

  return { data, errors };
}

module.exports = { validateMovie, validateScreening, toInt, AGE_RATINGS, FORMATS };
