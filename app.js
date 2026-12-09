(function () {
  'use strict';

  var DAYS = [
    { key: 'Su', ar: 'الأحد' },
    { key: 'Mo', ar: 'الاثنين' },
    { key: 'Tu', ar: 'الثلاثاء' },
    { key: 'We', ar: 'الأربعاء' },
    { key: 'Th', ar: 'الخميس' }
  ];
  var PERIODS = [1, 2, 3, 4, 5, 6, 7, 8];
  // التوقيت الشتوي: الحصة الرابعة تختلف بين الصف الأول وبقية الصفوف
  var TIMES = { 1: '7:30 - 8:10', 2: '8:10 - 8:50', 3: '8:50 - 9:30', 4: '9:30 - 10:10', 5: '10:35 - 11:15', 6: '11:15 - 11:55', 7: '11:55 - 12:35', 8: '12:35 - 1:15' };
  var TIMES_G1 = { 4: '9:55 - 10:35' };
  function periodTime(p, cls) { return (/^G1/.test(cls) && TIMES_G1[p]) || TIMES[p]; }
  var ORD = ['', 'الأولى', 'الثانية', 'الثالثة', 'الرابعة', 'الخامسة', 'السادسة', 'السابعة', 'الثامنة'];

  var T = window.TIMETABLE;
  var R = window.RULES || { noSubstitute: [], priority: [] };
  var state = { day: todayKey(), absent: {}, unavail: {}, priority: {}, overrides: {} };
  R.noSubstitute.forEach(function (n) { state.unavail[n] = 1; });
  R.priority.forEach(function (n) { state.priority[n] = 1; });

  var $ = function (id) { return document.getElementById(id); };

  function todayKey() {
    var map = { Sun: 'Su', Mon: 'Mo', Tue: 'Tu', Wed: 'We', Thu: 'Th' };
    var wd = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'Asia/Riyadh' }).format(new Date());
    return map[wd] || 'Su';
  }

  function lessonsOn(t, day) {
    return t.lessons.filter(function (l) { return l[0] === day; });
  }

  function settings() {
    return {
      maxDay: parseInt($('maxDay').value, 10) || 6,
      maxRun: parseInt($('maxRun').value, 10) || 5,
      maxSubs: parseInt($('maxSubs').value, 10) || 2,
      recessBreaks: $('recessBreaks').checked
    };
  }

  // Longest run of consecutive periods in a set.
  function longestRun(set, recessBreaks) {
    var best = 0, run = 0;
    PERIODS.forEach(function (p) {
      if (recessBreaks && (p === 4 || p === 5)) run = 0; // recess before period 4 (grade 1) and period 5 (grades 2-6)
      if (set[p]) { run++; if (run > best) best = run; } else run = 0;
    });
    return best;
  }

  // Build the substitution plan for the selected day.
  function plan() {
    var s = settings();
    var day = state.day;
    var busy = {}, subs = {}, present = [], week = {};
    T.forEach(function (t) {
      busy[t.name] = {};
      week[t.name] = t.lessons.length;
      subs[t.name] = {};
      lessonsOn(t, day).forEach(function (l) { busy[t.name][l[1]] = l; });
      var hasLessons = Object.keys(busy[t.name]).length > 0;
      // A teacher with no lessons on this day is assumed not to be at school.
      if (!state.absent[t.name] && !state.unavail[t.name] && hasLessons) present.push(t.name);
    });

    var slots = [];
    T.forEach(function (t) {
      if (!state.absent[t.name]) return;
      lessonsOn(t, day).forEach(function (l) {
        slots.push({ key: t.name + '|' + l[1], absent: t.name, period: l[1], subject: l[2], cls: l[3], sub: null });
      });
    });
    slots.sort(function (a, b) { return a.period - b.period || a.absent.localeCompare(b.absent); });

    function load(n) { return Object.keys(busy[n]).length + Object.keys(subs[n]).length; }
    function subCount(n) { return Object.keys(subs[n]).length; }
    function eligible(n, p) {
      if (busy[n][p] || subs[n][p]) return false;
      if (load(n) + 1 > s.maxDay) return false;
      if (subCount(n) + 1 > s.maxSubs) return false;
      var all = {};
      Object.keys(busy[n]).forEach(function (k) { all[k] = 1; });
      Object.keys(subs[n]).forEach(function (k) { all[k] = 1; });
      all[p] = 1;
      return longestRun(all, s.recessBreaks) <= s.maxRun;
    }
    function rank(a, b) {
      var pa = state.priority[a] ? 0 : 1, pb = state.priority[b] ? 0 : 1;
      return pa - pb || load(a) - load(b) || subCount(a) - subCount(b) || week[a] - week[b] || a.localeCompare(b);
    }

    // Manual choices first, then fill the rest automatically.
    slots.forEach(function (sl) {
      var o = state.overrides[sl.key];
      if (o && present.indexOf(o) >= 0 && eligible(o, sl.period)) { sl.sub = o; sl.manual = true; subs[o][sl.period] = 1; }
    });
    slots.forEach(function (sl) {
      if (sl.sub) return;
      var c = present.filter(function (n) { return eligible(n, sl.period); }).sort(rank);
      if (c.length) { sl.sub = c[0]; subs[c[0]][sl.period] = 1; }
    });

    // Options for each row: who else could take it given the other assignments.
    slots.forEach(function (sl) {
      if (sl.sub) delete subs[sl.sub][sl.period];
      sl.options = present.filter(function (n) { return eligible(n, sl.period); }).sort(rank);
      if (sl.sub) subs[sl.sub][sl.period] = 1;
    });

    var loads = present.map(function (n) {
      return { name: n, own: Object.keys(busy[n]).length, got: subCount(n), total: load(n) };
    }).sort(function (a, b) { return a.total - b.total || a.name.localeCompare(b.name); });

    return { slots: slots, loads: loads, settings: s };
  }

  function dayAr(k) { return DAYS.filter(function (d) { return d.key === k; })[0].ar; }

  function el(tag, attrs, text) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    if (text != null) e.textContent = text;
    return e;
  }

  function renderChips() {
    var q = $('search').value.trim().toLowerCase();
    var box = $('teacherList');
    box.innerHTML = '';
    T.forEach(function (t) {
      if (q && t.name.toLowerCase().indexOf(q) < 0 && !state.absent[t.name]) return;
      var n = lessonsOn(t, state.day).length;
      var b = el('button', { type: 'button', class: 'chip' + (state.absent[t.name] ? ' on' : '') }, t.name);
      b.appendChild(el('span', { class: 'n' }, '(' + n + ')'));
      b.onclick = function () {
        if (state.absent[t.name]) delete state.absent[t.name]; else state.absent[t.name] = 1;
        state.overrides = {};
        renderChips();
        if (!$('result').classList.contains('hidden')) render();
      };
      box.appendChild(b);
    });

    var ub = $('unavailList');
    ub.innerHTML = '';
    T.forEach(function (t) {
      if (state.absent[t.name]) return;
      var b = el('button', { type: 'button', class: 'chip' + (state.unavail[t.name] ? ' on' : '') }, t.name);
      b.onclick = function () {
        if (state.unavail[t.name]) delete state.unavail[t.name]; else state.unavail[t.name] = 1;
        renderChips();
        if (!$('result').classList.contains('hidden')) render();
      };
      ub.appendChild(b);
    });

    var pb = $('priorityList');
    pb.innerHTML = '';
    T.forEach(function (t) {
      if (state.absent[t.name] || state.unavail[t.name]) return;
      var b = el('button', { type: 'button', class: 'chip' + (state.priority[t.name] ? ' on' : '') }, t.name);
      b.onclick = function () {
        if (state.priority[t.name]) delete state.priority[t.name]; else state.priority[t.name] = 1;
        renderChips();
        if (!$('result').classList.contains('hidden')) render();
      };
      pb.appendChild(b);
    });
  }

  var lastPlan = null;

  function render() {
    var p = plan();
    lastPlan = p;
    var names = Object.keys(state.absent);
    $('result').classList.remove('hidden');
    $('resultTitle').textContent = 'جدول الاحتياط ليوم ' + dayAr(state.day);
    var box = $('tables');
    box.innerHTML = '';
    if (!names.length) { box.appendChild(el('p', null, 'لم يتم اختيار أي معلمة غائبة.')); $('loads').innerHTML = ''; return; }

    names.sort().forEach(function (name) {
      var rows = p.slots.filter(function (s) { return s.absent === name; });
      box.appendChild(el('h4', null, name));
      if (!rows.length) { box.appendChild(el('p', null, 'ليس لديها حصص في هذا اليوم.')); return; }
      var tbl = el('table');
      var hr = el('tr');
      ['الحصة', 'الوقت', 'الفصل', 'المادة', 'المعلمة البديلة'].forEach(function (h) { hr.appendChild(el('th', null, h)); });
      tbl.appendChild(hr);
      rows.forEach(function (s) {
        var tr = el('tr', s.sub ? null : { class: 'none' });
        tr.appendChild(el('td', null, ORD[s.period]));
        tr.appendChild(el('td', { class: 'tm' }, periodTime(s.period, s.cls)));
        tr.appendChild(el('td', null, s.cls));
        tr.appendChild(el('td', null, s.subject));
        var td = el('td', { class: 'sub-name' });
        var sel = el('select');
        if (!s.sub) sel.appendChild(el('option', { value: '' }, 'لا توجد معلمة متاحة'));
        var opts = s.options.slice();
        if (s.sub && opts.indexOf(s.sub) < 0) opts.unshift(s.sub);
        opts.forEach(function (n) {
          var o = el('option', { value: n }, n);
          if (n === s.sub) o.selected = true;
          sel.appendChild(o);
        });
        sel.onchange = function () {
          if (sel.value) state.overrides[s.key] = sel.value; else delete state.overrides[s.key];
          render();
        };
        td.appendChild(sel);
        tr.appendChild(td);
        tbl.appendChild(tr);
      });
      box.appendChild(tbl);
    });

    var lb = $('loads');
    lb.innerHTML = '';
    p.loads.forEach(function (l) {
      var cls = 'load' + (l.got ? ' got' : '') + (l.total >= p.settings.maxDay ? ' full' : '');
      lb.appendChild(el('span', { class: cls, title: 'حصصها: ' + l.own + ' + احتياط: ' + l.got }, l.name + ': ' + l.total + (l.got ? ' (+' + l.got + ')' : '')));
    });
  }

  function asText() {
    if (!lastPlan) return '';
    var out = ['جدول الاحتياط - يوم ' + dayAr(state.day), ''];
    Object.keys(state.absent).sort().forEach(function (name) {
      out.push('الغائبة: ' + name);
      lastPlan.slots.filter(function (s) { return s.absent === name; }).forEach(function (s) {
        out.push('الحصة ' + ORD[s.period] + ' (' + periodTime(s.period, s.cls) + ') - ' + s.cls + ' (' + s.subject + '): ' + (s.sub || 'لا توجد معلمة متاحة'));
      });
      out.push('');
    });
    out.push('المشرفة الأكاديمية: آيات البحيري');
    out.push('مديرة المدرسة: شذا العرابي');
    return out.join('\n').trim();
  }

  function init() {
    var lg = $('logo');
    if (lg) { lg.addEventListener('error', function () { lg.remove(); }); if (lg.complete && !lg.naturalWidth) lg.remove(); }
    var ds = $('day');
    DAYS.forEach(function (d) {
      var o = el('option', { value: d.key }, d.ar);
      if (d.key === state.day) o.selected = true;
      ds.appendChild(o);
    });
    ds.onchange = function () { state.day = ds.value; state.overrides = {}; renderChips(); if (!$('result').classList.contains('hidden')) render(); };
    $('search').oninput = renderChips;
    $('search').onkeydown = function (e) {
      if (e.key !== 'Enter') return;
      var first = document.querySelector('#teacherList .chip:not(.on)');
      if (first) { first.click(); $('search').value = ''; renderChips(); }
    };
    ['maxDay', 'maxRun', 'maxSubs', 'recessBreaks'].forEach(function (id) {
      $(id).onchange = function () { if (!$('result').classList.contains('hidden')) render(); };
    });
    $('go').onclick = function () { render(); $('result').scrollIntoView({ behavior: 'smooth' }); };
    $('print').onclick = function () { window.print(); };
    $('copy').onclick = function () {
      var txt = asText();
      var done = function () { $('copy').textContent = 'تم النسخ ✓'; setTimeout(function () { $('copy').textContent = 'نسخ النص'; }, 1500); };
      if (navigator.clipboard) navigator.clipboard.writeText(txt).then(done, function () { window.prompt('انسخي النص:', txt); });
      else window.prompt('انسخي النص:', txt);
    };
    renderChips();
  }

  window.SubPlanner = { plan: plan, state: state, longestRun: longestRun };
  init();
})();
