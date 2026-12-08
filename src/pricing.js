function priceTickets({ seats, startsAt, studentCount = 0, discounts }) {
  const active = discounts.filter((d) => d.is_active);
  const hour = Number(String(startsAt).slice(11, 13));

  const forAll = active.filter((d) =>
    (d.rule_type === 'morning' && hour < d.max_start_hour) ||
    (d.rule_type === 'group' && seats.length >= d.min_seats));
  const student = active.find((d) => d.rule_type === 'student');

  const studentSeatIds = new Set(
    student
      ? [...seats].sort((a, b) => b.price - a.price).slice(0, Math.max(0, studentCount)).map((s) => s.id)
      : [],
  );

  return seats.map((seat) => {
    const candidates = studentSeatIds.has(seat.id) ? [...forAll, student] : forAll;
    const best = candidates.reduce((top, d) => (!top || Number(d.percent) > Number(top.percent) ? d : top), null);
    const price = best ? Math.max(1, Math.round((seat.price * (100 - Number(best.percent))) / 100)) : seat.price;
    return {
      seat_id: seat.id,
      full_price: seat.price,
      price,
      discount_code: best ? best.code : null,
    };
  });
}

module.exports = { priceTickets };
