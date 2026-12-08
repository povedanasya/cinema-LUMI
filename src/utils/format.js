const pad = (n) => String(n).padStart(2, '0');

const toDateString = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function nowString() {
  const d = new Date();
  return `${toDateString(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function todayString() {
  return toDateString(new Date());
}

function minutesUntil(dateTime) {
  const [d, t] = dateTime.split(' ');
  const [y, m, day] = d.split('-').map(Number);
  const [h, min] = t.split(':').map(Number);
  return Math.floor((new Date(y, m - 1, day, h, min) - Date.now()) / 60000);
}

function time(dateTime) {
  return dateTime.slice(11, 16);
}

function dayLabel(date) {
  const day = date.slice(0, 10);
  const today = new Date();
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);

  if (day === toDateString(today)) return 'Сьогодні';
  if (day === toDateString(tomorrow)) return 'Завтра';

  const [y, m, d] = day.split('-').map(Number);
  const label = new Date(y, m - 1, d).toLocaleDateString('uk-UA', { weekday: 'long', day: 'numeric', month: 'long' });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function fullDate(date) {
  const [y, m, d] = date.slice(0, 10).split('-').map(Number);
  const label = new Date(y, m - 1, d).toLocaleDateString('uk-UA', { weekday: 'long', day: 'numeric', month: 'long' });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function dayMonth(date) {
  return `${date.slice(8, 10)}.${date.slice(5, 7)}`;
}

function weekdayShort(date) {
  const [y, m, d] = date.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('uk-UA', { weekday: 'short' });
}

function percent(value) {
  return `${Number(value ?? 0).toLocaleString('uk-UA', { maximumFractionDigits: 1 })}%`;
}

function plural(n, [one, few, many]) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  const word = mod10 === 1 && mod100 !== 11 ? one
    : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14) ? few
    : many;
  return `${Number(n).toLocaleString('uk-UA')} ${word}`;
}

function maskEmail(email) {
  const [name, domain] = String(email).split('@');
  return `${name.slice(0, 2)}•••@${domain}`;
}

function maskPhone(phone) {
  const s = String(phone);
  return s.length > 6 ? s.slice(0, 4) + '•'.repeat(s.length - 6) + s.slice(-2) : s;
}

function num(value) {
  return Math.round(value ?? 0).toLocaleString('uk-UA');
}

function shortDate(date) {
  const [y, m, d] = date.slice(0, 10).split('-').map(Number);
  const options = { day: 'numeric', month: 'long' };
  if (y !== new Date().getFullYear()) options.year = 'numeric';
  return new Date(y, m - 1, d).toLocaleDateString('uk-UA', options);
}

function duration(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h && `${h} год`, m && `${m} хв`].filter(Boolean).join(' ');
}

function price(value) {
  return `${Math.round(value).toLocaleString('uk-UA')} ₴`;
}

function poster(id) {
  return {
    variant: id % 5,
    orbX: 22 + ((id * 37) % 56),
    orbY: 16 + ((id * 23) % 34),
  };
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

module.exports = {
  nowString, todayString, minutesUntil, time, dayLabel, fullDate, shortDate, dayMonth, weekdayShort,
  duration, price, percent, num, plural, poster, pad2, maskEmail, maskPhone,
};
