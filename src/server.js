const app = require('./app');
const { pool, DATABASE_URL } = require('./db');
const { ensureDatabase } = require('../db/init');

const PORT = process.env.PORT || 3000;

async function waitForDatabase(attempts = 10) {
  for (let i = 1; i <= attempts; i++) {
    try {
      await pool.query('SELECT 1');
      return;
    } catch (err) {
      if (i === attempts) throw err;
      console.log(`БД ще недоступна (${err.code || err.message}), спроба ${i}/${attempts}...`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

async function start() {
  await waitForDatabase();
  await ensureDatabase(pool);

  const autoCancel = require('./jobs/auto-cancel');
  const timer = autoCancel.start();

  const server = app.listen(PORT, () => {
    console.log(`Сервер запущено: http://localhost:${PORT}`);
    console.log(`БД: ${DATABASE_URL.replace(/:[^:@/]+@/, ':***@')}`);
  });

  const shutdown = () => {
    clearInterval(timer);
    server.close(() => pool.end().finally(() => process.exit(0)));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start().catch((err) => {
  console.error('Не вдалося запустити сервер:', err.message);
  console.error('Перевірте, що PostgreSQL запущено (docker compose up -d db) і DATABASE_URL правильний.');
  process.exit(1);
});
