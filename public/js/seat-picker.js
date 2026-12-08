(function () {
  var script = document.currentScript;
  var form = document.getElementById('booking-form');
  if (!form) return;

  var max = Number(script.dataset.max) || 8;
  var discounts = [];
  try { discounts = JSON.parse(form.dataset.discounts || '[]'); } catch (e) { discounts = []; }
  var startHour = Number((form.dataset.startsAt || '').slice(11, 13));

  var summary = document.getElementById('order-summary');
  var list = summary.querySelector('[data-list]');
  var empty = summary.querySelector('[data-empty]');
  var total = summary.querySelector('[data-total]');
  var totalValue = summary.querySelector('[data-total-value]');
  var studentsInput = document.getElementById('students');

  function priceTickets(seats, studentCount) {
    var forAll = discounts.filter(function (d) {
      return (d.rule_type === 'morning' && startHour < d.max_start_hour) ||
             (d.rule_type === 'group' && seats.length >= d.min_seats);
    });
    var student = discounts.filter(function (d) { return d.rule_type === 'student'; })[0];
    var studentIds = {};
    if (student) {
      seats.slice().sort(function (a, b) { return b.price - a.price; })
        .slice(0, studentCount).forEach(function (s) { studentIds[s.id] = true; });
    }
    return seats.map(function (seat) {
      var candidates = studentIds[seat.id] ? forAll.concat([student]) : forAll;
      var best = null;
      candidates.forEach(function (d) { if (!best || Number(d.percent) > Number(best.percent)) best = d; });
      var price = best ? Math.max(1, Math.round(seat.price * (100 - Number(best.percent)) / 100)) : seat.price;
      return { seat: seat, price: price, discount: best };
    });
  }

  function update() {
    var checked = Array.prototype.slice.call(form.querySelectorAll('input[name="seats"]:checked'));
    var seats = checked.map(function (input) {
      return { id: input.value, row: input.dataset.row, num: input.dataset.seat, price: Number(input.dataset.price) };
    });

    if (studentsInput) {
      studentsInput.max = String(seats.length);
      if (Number(studentsInput.value) > seats.length) studentsInput.value = String(seats.length);
    }
    var studentCount = studentsInput ? Math.max(0, Number(studentsInput.value) || 0) : 0;

    var sum = 0;
    list.innerHTML = '';
    priceTickets(seats, studentCount).forEach(function (t) {
      sum += t.price;
      var li = document.createElement('li');
      var left = document.createElement('span');
      left.textContent = 'Ряд ' + t.seat.row + ', місце ' + t.seat.num;
      if (t.discount) {
        var tag = document.createElement('small');
        tag.className = 'discount-tag';
        tag.textContent = t.discount.name;
        left.appendChild(tag);
      }
      var right = document.createElement('span');
      if (t.discount) {
        var old = document.createElement('s');
        old.className = 'muted';
        old.textContent = t.seat.price + ' ₴';
        right.appendChild(old);
        right.appendChild(document.createTextNode(' '));
      }
      right.appendChild(document.createTextNode(t.price + ' ₴'));
      li.appendChild(left);
      li.appendChild(right);
      list.appendChild(li);
    });

    empty.hidden = seats.length > 0;
    total.hidden = seats.length === 0;
    totalValue.textContent = sum + ' ₴';

    form.querySelectorAll('.seat:not(.seat-taken) input').forEach(function (input) {
      input.disabled = !input.checked && seats.length >= max;
    });
  }

  form.addEventListener('change', update);
  if (studentsInput) studentsInput.addEventListener('input', update);
  update();
})();
