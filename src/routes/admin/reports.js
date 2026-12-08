const express = require('express');

const Reports = require('../../models/reports');
const charts = require('../../utils/charts');
const { todayString } = require('../../utils/format');

const router = express.Router();

const MAX_DAYS = 366;

const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

function shiftDate(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  const next = new Date(y, m - 1, d + n);
  return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`;
}

const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

function presets(today) {
  return [
    { key: 'today', label: 'Сьогодні', from: today, to: today },
    { key: 'week', label: '7 днів', from: today, to: shiftDate(today, 6) },
    { key: 'past7', label: 'Минулі 7 днів', from: shiftDate(today, -7), to: shiftDate(today, -1) },
    { key: 'month', label: '30 днів', from: shiftDate(today, -15), to: shiftDate(today, 14) },
  ];
}

function readPeriod(query) {
  const today = todayString();
  const list = presets(today);
  const preset = list.find((p) => p.key === query.preset);
  let from = preset ? preset.from : isDate(query.from) ? query.from : list[1].from;
  let to = preset ? preset.to : isDate(query.to) ? query.to : list[1].to;
  if (from > to) [from, to] = [to, from];
  if (daysBetween(from, to) > MAX_DAYS) to = shiftDate(from, MAX_DAYS);
  const active = list.find((p) => p.from === from && p.to === to)?.key ?? null;
  return { from, to, presets: list, active };
}

router.get('/', async (req, res) => {
  const period = readPeriod(req.query);
  const { from, to } = period;

  const [summary, days, movies, halls, hours, seatTypes, customers] = await Promise.all([
    Reports.summary(from, to),
    Reports.byDay(from, to),
    Reports.topMovies(from, to),
    Reports.halls(from, to),
    Reports.byHour(from, to),
    Reports.seatTypes(from, to),
    Reports.topCustomers(from, to),
  ]);

  res.render('admin/reports', {
    title: 'Звіти',
    period,
    summary,
    days,
    daysScale: charts.niceScale(Math.max(0, ...days.map((d) => d.paid + d.booked))),
    movies,
    moviesMax: Math.max(0, ...movies.map((m) => m.revenue)),
    halls,
    hours,
    seatTypes,
    seatTotal: seatTypes.reduce((sum, s) => sum + s.revenue, 0),
    customers,
    charts,
  });
});

router.get('/export.csv', async (req, res) => {
  const { from, to } = readPeriod(req.query);
  const rows = await Reports.exportRows(from, to);

  const header = ['Дата', 'Час', 'Фільм', 'Зал', 'Формат', 'Місць', 'Продано', 'Заповненість, %', 'Оплачено, грн', 'Заброньовано, грн'];
  const cell = (v) => {
    const s = String(v ?? '');
    return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [header, ...rows.map((r) => [
    r.date, r.time, r.title, r.hall, r.format, r.capacity, r.sold,
    String(r.occupancy).replace('.', ','), r.revenue_paid, r.revenue_booked,
  ])].map((line) => line.map(cell).join(';'));

  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', `attachment; filename="lumi-report-${from}_${to}.csv"`);
  res.send('﻿' + lines.join('\r\n'));
});

module.exports = router;
