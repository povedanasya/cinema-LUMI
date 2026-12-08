function niceScale(maxValue, tickCount = 4) {
  if (!maxValue || maxValue <= 0) return { max: 1, ticks: [0] };
  const rough = maxValue / tickCount;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const residual = rough / magnitude;
  const niceStep = (residual <= 1 ? 1 : residual <= 2 ? 2 : residual <= 2.5 ? 2.5 : residual <= 5 ? 5 : 10) * magnitude;
  const max = Math.ceil(maxValue / niceStep) * niceStep;
  const ticks = [];
  for (let v = 0; v <= max + niceStep / 2; v += niceStep) ticks.push(Math.round(v * 100) / 100);
  return { max, ticks };
}

function axisLabel(value) {
  if (value >= 10000) return `${Math.round(value / 1000).toLocaleString('uk-UA')} тис.`;
  return Math.round(value).toLocaleString('uk-UA');
}

function pct(value, max) {
  return max > 0 ? Math.max(0, Math.min(100, (100 * value) / max)) : 0;
}

module.exports = { niceScale, axisLabel, pct };
