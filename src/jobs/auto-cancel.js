const Bookings = require('../models/bookings');
const Audit = require('../models/audit');
const { AUTO_CANCEL_INTERVAL_MS, BOOKING_CLOSE_MINUTES } = require('../config');

let running = false;

async function runOnce() {
  if (running) return [];
  running = true;
  try {
    const cancelled = await Bookings.cancelExpired();
    if (cancelled.length) {
      console.log(`Автоскасування: ${cancelled.length} неоплачених бронювань (${cancelled.map((b) => b.code).join(', ')})`);
      await Audit.log(null, 'booking.auto_cancel', {
        details: { count: cancelled.length, codes: cancelled.map((b) => b.code), minutes_before: BOOKING_CLOSE_MINUTES },
      });
    }
    return cancelled;
  } catch (err) {
    console.error('Автоскасування не вдалося:', err.message);
    return [];
  } finally {
    running = false;
  }
}

function start() {
  runOnce();
  const timer = setInterval(runOnce, AUTO_CANCEL_INTERVAL_MS);
  timer.unref();
  return timer;
}

module.exports = { start, runOnce };
