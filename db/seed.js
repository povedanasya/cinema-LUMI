const { generateBookingCode } = require('../src/utils/booking-code');
const { hashPassword } = require('../src/auth/password');
const { priceTickets } = require('../src/pricing');

const VIEWER = {
  full_name: 'Глядач', email: 'viewer@lumi.test',
  passwordEnv: 'SEED_VIEWER_PASSWORD',
  passwordHash: 'scrypt$16384$8$1$FnHQdCufX8lIZ6kB62BE9g==$pF5fKgTOkokGKi0idHsKXTSWVSe0csQkFHY55cR9hJumac/xAxPeGlj8swQldfRWkRE9eips2KY7MKJ1klKpJg==',
};

const STAFF = [
  { full_name: 'Адміністратор', email: 'admin@lumi.test', role: 'admin',
    passwordEnv: 'SEED_ADMIN_PASSWORD',
    passwordHash: 'scrypt$16384$8$1$PwVC1qIXuiwoETArb+HsYQ==$gCbP3j9FKHuqRqSqbhVF6/V8EOypQqKaD27sUobNNL090b1oUZDvQK9/O/JCI8YWcPK8O1n9N2iOhVprFFRlIA==' },
  { full_name: 'Менеджер', email: 'manager@lumi.test', role: 'manager',
    passwordEnv: 'SEED_MANAGER_PASSWORD',
    passwordHash: 'scrypt$16384$8$1$bVyKZRuXeYPWTmpXgPZOGw==$lzWCwzWIFk+be+RONKIMQHkI218PkUKtOLVo3wUX8qNYW2Q8/BDPEFqskRsXMKgqUoQIIEAHkgg0E4hEy0XQBw==' },
  { full_name: 'Касир', email: 'cashier@lumi.test', role: 'cashier',
    passwordEnv: 'SEED_CASHIER_PASSWORD',
    passwordHash: 'scrypt$16384$8$1$D/mo4Vi94sMhBgL3VzBWZQ==$KdvLWR9AE3jgH64JK95BzNXJDcqqYCpvYkby/Of3wTICeuaIbTvOmdyAoebZlnDmsUrWinSZnSf7hhTGCihPbg==' },
];

async function seedPasswordHash(account) {
  const override = process.env[account.passwordEnv];
  return override ? hashPassword(override) : account.passwordHash;
}

const SEAT_TYPES = [
  { code: 'standard', name: 'Стандарт', price_multiplier: 1 },
  { code: 'vip', name: 'VIP', price_multiplier: 1.5 },
];

const GENRES = [
  'Бойовик', 'Драма', 'Комедія', 'Трилер', 'Фантастика', 'Анімація', 'Жахи',
  'Мелодрама', 'Пригоди', 'Сімейний', 'Біографія', 'Мюзикл', 'Фентезі', 'Кримінал',
];

const MOVIES = [
  {
    title: 'Дюна: Частина друга', original_title: 'Dune: Part Two',
    description: 'Пол Атрід об’єднується з фрименами пустельної планети Арракіс, щоб помститися тим, хто знищив його родину. Тепер йому доведеться обирати між коханням і долею, яку йому пророкують.',
    director: 'Дені Вільнев', release_year: 2024, duration_min: 166, age_rating: '12+',
    genres: ['Фантастика', 'Пригоди', 'Драма'], poster: 'dune-part-two',
  },
  {
    title: 'Оппенгеймер', original_title: 'Oppenheimer',
    description: 'Історія фізика Роберта Оппенгеймера, який очолив створення атомної бомби, і ціни, яку йому довелося заплатити за власне відкриття.',
    director: 'Крістофер Нолан', release_year: 2023, duration_min: 180, age_rating: '16+',
    genres: ['Біографія', 'Драма'], poster: 'oppenheimer',
  },
  {
    title: 'Інтерстеллар', original_title: 'Interstellar',
    description: 'Земля стає непридатною для життя, і колишній пілот вирушає крізь кротовину шукати людству новий дім, залишаючи вдома дітей, для яких час плине інакше.',
    director: 'Крістофер Нолан', release_year: 2014, duration_min: 169, age_rating: '12+',
    genres: ['Фантастика', 'Драма', 'Пригоди'], poster: 'interstellar',
  },
  {
    title: 'Головоломка 2', original_title: 'Inside Out 2',
    description: 'Райлі стає підлітком, і в штабі її емоцій з’являються нові мешканки на чолі з Тривогою. Радості та друзям доведеться відстоювати те, якою Райлі виросте.',
    director: 'Келсі Манн', release_year: 2024, duration_min: 96, age_rating: '0+',
    genres: ['Анімація', 'Комедія', 'Сімейний'], poster: 'inside-out-2',
  },
  {
    title: 'Паразити', original_title: 'Parasite',
    description: 'Бідна родина Кім одна за одною влаштовується працювати в заможний дім Паків. План здається бездоганним, доки в будинку не відкривається несподівана таємниця.',
    director: 'Пон Джун Хо', release_year: 2019, duration_min: 132, age_rating: '16+',
    genres: ['Трилер', 'Драма', 'Комедія'], poster: 'parasite',
  },
  {
    title: 'Ла-Ла Ленд', original_title: 'La La Land',
    description: 'Джазовий піаніст і акторка-початківиця закохуються в Лос-Анджелесі, але мрії кожного з них поступово тягнуть їх у різні боки.',
    director: 'Демієн Шазелл', release_year: 2016, duration_min: 128, age_rating: '12+',
    genres: ['Мюзикл', 'Мелодрама', 'Драма'], poster: 'la-la-land',
  },
  {
    title: 'Джон Уік 4', original_title: 'John Wick: Chapter 4',
    description: 'Джон Уік шукає спосіб звільнитися від влади Правління, а нагорода за його голову зростає з кожною годиною — від Нью-Йорка до Парижа й Осаки.',
    director: 'Чад Стахелскі', release_year: 2023, duration_min: 169, age_rating: '18+',
    genres: ['Бойовик', 'Трилер', 'Кримінал'], poster: 'john-wick-4',
  },
  {
    title: 'Тихе місце', original_title: 'A Quiet Place',
    description: 'Родина виживає у світі, де сліпі істоти полюють на будь-який звук. Кожен крок, слово чи необережний подих можуть стати останніми.',
    director: 'Джон Красінскі', release_year: 2018, duration_min: 90, age_rating: '16+',
    genres: ['Жахи', 'Фантастика', 'Драма'], poster: 'a-quiet-place',
  },
  {
    title: 'Мавка. Лісова пісня', original_title: 'Mavka: The Forest Song',
    description: 'Мавка, душа лісу, закохується в юного музиканта Лукаша. Їй доведеться обирати між почуттями та обов’язком берегині, коли лісу загрожують люди.',
    director: 'Олександра Рубан', release_year: 2023, duration_min: 99, age_rating: '0+',
    genres: ['Анімація', 'Фентезі', 'Сімейний'], poster: 'mavka',
  },
  {
    title: 'Початок', original_title: 'Inception',
    description: 'Кобб краде секрети, проникаючи в чужі сни. Цього разу йому пропонують зворотне завдання — непомітно вкласти ідею в підсвідомість спадкоємця корпорації, і ціна помилки може коштувати власного розуму.',
    director: 'Крістофер Нолан', release_year: 2010, duration_min: 148, age_rating: '12+',
    genres: ['Фантастика', 'Бойовик', 'Трилер'], poster: 'inception',
  },
  {
    title: 'Барбі', original_title: 'Barbie',
    description: 'Життя в ідеальному рожевому Барбіленді дає тріщину, і Барбі разом із Кеном вирушає у справжній світ, де з’ясовується, що бути собою значно складніше, ніж здавалося.',
    director: 'Ґрета Ґервіґ', release_year: 2023, duration_min: 114, age_rating: '12+',
    genres: ['Комедія', 'Фентезі'], poster: 'barbie',
  },
  {
    title: 'Людина-павук: Крізь всесвіт', original_title: 'Spider-Man: Across the Spider-Verse',
    description: 'Майлз Моралес вирушає мультивсесвітом слідом за Гвен Стейсі й зустрічає цілу спільноту людей-павуків. Але їхні правила змушують його обирати між рідними й порятунком усіх світів.',
    director: 'Хоакім Дус Сантус, Кемп Пауерс, Джастін К. Томпсон', release_year: 2023, duration_min: 140, age_rating: '6+',
    genres: ['Анімація', 'Бойовик', 'Пригоди'], poster: 'spider-verse',
  },
];

const HALLS = [
  { name: 'Зал 1', rows: 9, seatsPerRow: 14, vipRows: 2 },
  { name: 'Зал 2', rows: 7, seatsPerRow: 12, vipRows: 1 },
  { name: 'Зал 3 · VIP', rows: 4, seatsPerRow: 8, vipRows: 4 },
];

const CUSTOMERS = [
  ['Олена Шевчук', 'olena.shevchuk@example.com', '+380501112233'],
  ['Дмитро Коваленко', 'dmytro.kovalenko@example.com', '+380672223344'],
  ['Анна Ткаченко', 'anna.tkachenko@example.com', null],
  ['Ігор Кравченко', 'ihor.kravchenko@example.com', '+380933334455'],
  ['Марія Олійник', 'maria.oliynyk@example.com', '+380504445566'],
  ['Сергій Бойко', 'serhiy.boyko@example.com', null],
  ['Юлія Павленко', 'yulia.pavlenko@example.com', '+380665556677'],
  ['Артем Романенко', 'artem.romanenko@example.com', '+380976667788'],
  ['Катерина Мороз', 'kateryna.moroz@example.com', null],
  ['Василь Іваненко', 'vasyl.ivanenko@example.com', '+380637778899'],
];

const PRICES = { '2D': 150, '3D': 190 };
const DAYS_BEFORE = 3;
const DAYS_AHEAD = 7;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const DISCOUNTS = [
  { code: 'student', rule_type: 'student', name: 'Студентський', percent: 30,
    description: 'Для студентів денної форми. Посвідчення показують у касі під час оплати.' },
  { code: 'morning', rule_type: 'morning', name: 'Ранковий сеанс', percent: 20, max_start_hour: 12,
    description: 'На всі сеанси, що починаються до 12:00.' },
  { code: 'group', rule_type: 'group', name: 'Компанією', percent: 10, min_seats: 4,
    description: 'Від 4 місць в одному бронюванні.' },
];

const REVIEW_BASE = {
  'dune-part-two': 4.6, 'oppenheimer': 4.4, 'interstellar': 4.8, 'inside-out-2': 4.5, 'parasite': 4.7,
  'la-la-land': 4.2, 'john-wick-4': 4.0, 'a-quiet-place': 3.9, 'mavka': 4.6,
  'inception': 4.7, 'barbie': 3.9, 'spider-verse': 4.6,
};
const REVIEW_COMMENTS = {
  5: ['Неймовірно! Хочеться подивитися ще раз.', 'Звук і картинка в залі — вау.', 'Один із найкращих фільмів, які я бачив у кіно.', null],
  4: ['Дуже сподобалось, хоча місцями затягнуто.', 'Гарний фільм, рекомендую дивитися на великому екрані.', null],
  3: ['Непогано, але очікував більшого.', 'На один раз.', null],
  2: ['Не моє, ледве додивився.', null],
  1: ['Зовсім не сподобалось.'],
};
const FIRST_SHOW_MIN = 10 * 60;
const LAST_SHOW_MIN = 22 * 60;
const BREAK_MIN = 20;

function createRandom(seed) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

const pad = (n) => String(n).padStart(2, '0');
const toDateString = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function parseSeedDate(name) {
  const value = process.env[name];
  if (!value) return null;
  if (!DATE_PATTERN.test(value)) throw new Error(`${name} має бути у форматі РРРР-ММ-ДД, отримано "${value}"`);
  const [y, m, d] = value.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function seedDays() {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const shift = (base, n) => new Date(base.getFullYear(), base.getMonth(), base.getDate() + n);

  const from = parseSeedDate('SEED_FROM');
  const to = parseSeedDate('SEED_TO');
  const first = from && from > today ? from : today;
  const last = to ?? shift(first, DAYS_AHEAD - 1);
  if (last < first) throw new Error('SEED_TO має бути не раніше за SEED_FROM і сьогоднішню дату.');

  const days = [];
  for (let n = -DAYS_BEFORE; n < 0; n++) days.push({ dateStr: toDateString(shift(today, n)), day: n });
  for (let date = first, n = 0; date <= last; date = shift(date, 1), n++) {
    days.push({ dateStr: toDateString(date), day: Math.min(n, DAYS_AHEAD - 1) });
  }
  return days;
}

const roundUpTo = (value, step) => Math.ceil(value / step) * step;

async function insertMany(client, table, columns, rows, returning = '') {
  const params = [];
  const values = rows.map((row) => {
    const placeholders = row.map((value) => {
      params.push(value);
      return `$${params.length}`;
    });
    return `(${placeholders.join(', ')})`;
  });
  const sql = `INSERT INTO ${table} (${columns.join(', ')}) VALUES ${values.join(', ')}` +
    (returning ? ` RETURNING ${returning}` : '');
  const { rows: result } = await client.query(sql, params);
  return result;
}

async function seed(client) {
  const random = createRandom(42);
  const multipliers = Object.fromEntries(SEAT_TYPES.map((t) => [t.code, t.price_multiplier]));

  const staffRows = [];
  for (const member of STAFF) {
    staffRows.push([member.full_name, member.email, member.role, await seedPasswordHash(member)]);
  }
  await insertMany(client, 'staff_users', ['full_name', 'email', 'role', 'password_hash'], staffRows);

  await insertMany(client, 'discounts', ['code', 'rule_type', 'name', 'description', 'percent', 'max_start_hour', 'min_seats'],
    DISCOUNTS.map((d) => [d.code, d.rule_type, d.name, d.description, d.percent, d.max_start_hour ?? null, d.min_seats ?? null]));
  const discounts = DISCOUNTS.map((d) => ({ ...d, is_active: true }));

  await insertMany(client, 'seat_types', ['code', 'name', 'price_multiplier'],
    SEAT_TYPES.map((t) => [t.code, t.name, t.price_multiplier]));

  const genreRows = await insertMany(client, 'genres', ['name'], GENRES.map((g) => [g]), 'id, name');
  const genreIds = Object.fromEntries(genreRows.map((g) => [g.name, g.id]));

  const movies = [];
  for (const { genres, ...m } of MOVIES) {
    const [{ id }] = await insertMany(client, 'movies',
      ['title', 'original_title', 'description', 'director', 'release_year', 'duration_min', 'age_rating'],
      [[m.title, m.original_title, m.description, m.director, m.release_year, m.duration_min, m.age_rating]], 'id');
    await insertMany(client, 'movie_genres', ['movie_id', 'genre_id'], genres.map((g) => [id, genreIds[g]]));
    movies.push({ id, duration: m.duration_min, ageRating: m.age_rating, poster: m.poster });
  }

  const halls = [];
  for (const hall of HALLS) {
    const [{ id }] = await insertMany(client, 'halls', ['name'], [[hall.name]], 'id');

    const seatRows = [];
    for (let row = 1; row <= hall.rows; row++) {
      const type = row > hall.rows - hall.vipRows ? 'vip' : 'standard';
      for (let num = 1; num <= hall.seatsPerRow; num++) seatRows.push([id, row, num, type]);
    }
    const seats = await insertMany(client, 'seats', ['hall_id', 'row_num', 'seat_num', 'seat_type'],
      seatRows, 'id, row_num, seat_type');

    const rows = [];
    for (const s of seats) (rows[s.row_num - 1] ??= []).push({ id: s.id, type: s.seat_type });
    halls.push({ id, rows, isVip: hall.vipRows === hall.rows });
  }

  const customerIds = (await insertMany(client, 'customers', ['full_name', 'email', 'phone'], CUSTOMERS, 'id'))
    .map((c) => c.id);

  const [{ id: viewerId }] = await insertMany(client, 'customers',
    ['full_name', 'email', 'phone', 'password_hash', 'registered_at'],
    [[VIEWER.full_name, VIEWER.email, null, await seedPasswordHash(VIEWER), toDateString(new Date()) + ' 00:00']], 'id');

  let movieCursor = 0;
  const pastPaid = [];

  for (const { dateStr, day } of seedDays()) {

    for (const [hallIndex, hall] of halls.entries()) {
      let minute = FIRST_SHOW_MIN + hallIndex * 30;

      while (minute <= LAST_SHOW_MIN) {
        let movie = movies[movieCursor++ % movies.length];
        if (hall.isVip && movie.ageRating === '0+') movie = movies[movieCursor++ % movies.length];

        const format = !hall.isVip && random() < 0.35 ? '3D' : '2D';
        const basePrice = PRICES[format] + (hall.isVip ? 60 : 0);
        const startsAt = `${dateStr} ${pad(Math.floor(minute / 60))}:${pad(minute % 60)}`;

        const [{ id: screeningId }] = await insertMany(client, 'screenings',
          ['movie_id', 'hall_id', 'starts_at', 'format', 'base_price'],
          [[movie.id, hall.id, startsAt, format, basePrice]], 'id');

        const occupancy = random() * Math.min(0.85, 0.75 - day * 0.08);
        for (const rowSeats of hall.rows) {
          let i = 0;
          while (i < rowSeats.length) {
            if (random() >= occupancy / 2.5) { i++; continue; }

            const size = Math.min(1 + Math.floor(random() * 4), rowSeats.length - i);
            const customerId = random() < 0.012 ? viewerId : customerIds[Math.floor(random() * customerIds.length)];
            const status = day < 0 || random() < 0.8 ? 'paid' : 'booked';

            const [{ id: bookingId }] = await insertMany(client, 'bookings',
              ['code', 'screening_id', 'customer_id', 'status'],
              [[generateBookingCode(random), screeningId, customerId, status]], 'id');

            const seats = rowSeats.slice(i, i + size)
              .map((seat) => ({ id: seat.id, price: Math.round(basePrice * multipliers[seat.type]) }));
            const studentCount = random() < 0.15 ? 1 : 0;
            const priced = priceTickets({ seats, startsAt, studentCount, discounts });
            await insertMany(client, 'tickets',
              ['booking_id', 'screening_id', 'seat_id', 'full_price', 'price', 'discount_code'],
              priced.map((t) => [bookingId, screeningId, t.seat_id, t.full_price, t.price, t.discount_code]));

            if (day < 0 && status === 'paid') pastPaid.push({ bookingId, customerId, movie, startsAt });
            i += size + 1;
          }
        }

        minute = roundUpTo(minute + movie.duration + BREAK_MIN, 10);
      }
    }
  }

  const reviewed = new Set();
  const reviewRows = [];
  for (const { bookingId, customerId, movie, startsAt } of pastPaid) {
    const key = `${movie.id}:${customerId}`;
    if (reviewed.has(key) || random() > 0.35) continue;
    reviewed.add(key);
    const base = REVIEW_BASE[movie.poster] ?? 4;
    const rating = Math.max(1, Math.min(5, Math.round(base + (random() - 0.5) * 2.2)));
    const pool = REVIEW_COMMENTS[rating];
    const [d, t] = startsAt.split(' ');
    const [y, mo, dd] = d.split('-').map(Number);
    const [h, mi] = t.split(':').map(Number);
    const written = new Date(y, mo - 1, dd, h, mi + movie.duration + 5 + Math.floor(random() * 600));
    const createdAt = `${toDateString(written)} ${pad(written.getHours())}:${pad(written.getMinutes())}`;
    reviewRows.push([movie.id, customerId, bookingId, rating, pool[Math.floor(random() * pool.length)], createdAt]);
  }
  if (reviewRows.length) {
    await insertMany(client, 'reviews', ['movie_id', 'customer_id', 'booking_id', 'rating', 'comment', 'created_at'], reviewRows);
  }
}

module.exports = seed;
module.exports.MOVIES = MOVIES;
