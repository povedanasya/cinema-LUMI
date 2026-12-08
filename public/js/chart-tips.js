(function () {
  var tip = document.querySelector('.chart-tip');
  if (!tip) return;
  var current = null;

  function show(el) {
    current = el;
    tip.textContent = el.getAttribute('data-tip');
    tip.hidden = false;
    var r = el.getBoundingClientRect();
    var t = tip.getBoundingClientRect();
    var left = r.left + r.width / 2 - t.width / 2;
    left = Math.max(8, Math.min(left, window.innerWidth - t.width - 8));
    var top = r.top - t.height - 10;
    if (top < 8) top = r.bottom + 10;
    tip.style.left = left + 'px';
    tip.style.top = top + 'px';
    el.classList.add('is-hover');
  }

  function hide() {
    if (current) current.classList.remove('is-hover');
    current = null;
    tip.hidden = true;
  }

  function target(e) {
    return e.target.closest && e.target.closest('[data-tip]');
  }

  document.addEventListener('mouseover', function (e) { var el = target(e); if (el) show(el); });
  document.addEventListener('mouseout', function (e) { if (target(e)) hide(); });
  document.addEventListener('focusin', function (e) { var el = target(e); if (el) show(el); });
  document.addEventListener('focusout', hide);
  window.addEventListener('scroll', hide, { passive: true });
})();
