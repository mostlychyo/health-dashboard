/* UI: file intake, state, and dashboard rendering. All data stays in memory in this tab. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const COLORS = { watch: '#111111', fitbit: '#4fae98' };
  const DAY = 864e5;
  const state = { apple: null, fitbit: null, watchStart: null, appleLast: null, busy: 0, sleepNight: null, sleepDevice: null };

  // ---------- helpers ----------
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const toMs = (s) => Date.parse(s + 'T00:00:00Z');
  const addDays = (s, n) => new Date(toMs(s) + n * DAY).toISOString().slice(0, 10);
  const daysBetween = (a, b) => Math.round((toMs(b) - toMs(a)) / DAY);
  const fmtDate = (s) => d3.utcFormat('%-d %b %Y')(new Date(toMs(s)));
  const fmtShort = (s) => d3.utcFormat('%-d %b')(new Date(toMs(s)));
  const vals = (rows, f) => rows.map((r) => r[f]).filter((v) => v !== null && v !== undefined && Number.isFinite(v));
  const mean = (rows, f) => { const v = vals(rows, f); return v.length ? d3.mean(v) : null; };
  const fmt = (v, d = 1) => (v === null || v === undefined ? '—' : Math.abs(v) >= 1000 ? d3.format(',.0f')(v) : d3.format(`.${d}f`)(v));
  const signed = (v, d = 1) => (v === null ? '—' : (v > 0 ? '+' : v < 0 ? '−' : '') + fmt(Math.abs(v), d));
  const pts = (rows, f) => rows.filter((r) => r[f] !== null && r[f] !== undefined && Number.isFinite(r[f])).map((r) => ({ date: r.date, v: r[f] }));

  // ---------- file intake ----------
  const worker = new Worker('js/worker.js');
  const jobs = new Map();
  let nextId = 1;
  worker.onmessage = (e) => {
    const { id, type } = e.data;
    const job = jobs.get(id);
    if (!job) return;
    if (type === 'progress') job.bar.style.width = Math.round(e.data.value * 100) + '%';
    else if (type === 'done') { jobs.delete(id); job.resolve(e.data.result); }
    else if (type === 'error') { jobs.delete(id); job.reject(new Error(e.data.message)); }
  };

  function readFile(file) {
    const id = nextId++;
    const row = el('div', 'pfile');
    const head = el('div', 'row');
    head.append(el('span', 'name', file.name), el('span', 'fine', (file.size / 1e6).toFixed(0) + ' MB'));
    const bar = el('div', 'bar'); const fill = el('i'); bar.appendChild(fill);
    row.append(head, bar);
    $('progress').appendChild(row);
    $('progress').hidden = false;
    return new Promise((resolve, reject) => {
      jobs.set(id, { bar: fill, resolve, reject });
      worker.postMessage({ id, file });
    });
  }

  async function handleFiles(list) {
    const files = [...list].filter((f) => /\.zip$/i.test(f.name) || f.type.includes('zip'));
    $('error').hidden = true;
    if (!files.length) { showError('Please drop .zip files: an Apple Health export or a Google Takeout.'); return; }
    showLanding();
    state.busy += files.length;
    const problems = [];
    await Promise.all(files.map(async (f) => {
      try {
        const res = await readFile(f);
        if (res.apple && res.apple.rows.length) { state.apple = res.apple.rows; state.watchStart = null; }
        if (res.fitbit && res.fitbit.rows.length) state.fitbit = res.fitbit.rows;
        if (!res.apple && !res.fitbit) problems.push(`${f.name}: no Apple Health or Google Health data found.`);
      } catch (err) {
        problems.push(`${f.name}: ${err.message}`);
      } finally { state.busy--; }
    }));
    $('progress').replaceChildren(); $('progress').hidden = true;
    if (problems.length) showError(problems.join(' '));
    if (state.apple || state.fitbit) render();
  }

  function showError(msg) { $('error').textContent = msg; $('error').hidden = false; }
  function showLanding() { $('landing').hidden = false; $('dash').hidden = true; }

  const drop = $('drop');
  ['dragenter', 'dragover'].forEach((t) => document.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((t) => document.addEventListener(t, (e) => { e.preventDefault(); if (t === 'drop' || e.target === document.documentElement) drop.classList.remove('over'); }));
  document.addEventListener('drop', (e) => { if (e.dataTransfer && e.dataTransfer.files.length) handleFiles(e.dataTransfer.files); });
  $('file-input').addEventListener('change', (e) => { handleFiles(e.target.files); e.target.value = ''; });
  drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('file-input').click(); } });
  $('add-btn').addEventListener('click', () => $('file-input').click());
  $('clear-btn').addEventListener('click', () => {
    state.apple = state.fitbit = state.watchStart = state.sleepNight = state.sleepDevice = null;
    $('sections').replaceChildren(); $('hero').replaceChildren(); $('add-btn').hidden = $('clear-btn').hidden = true;
    Charts.hideTip(); showLanding(); window.scrollTo(0, 0);
  });
  $('watch-start').addEventListener('change', (e) => { if (e.target.value) { state.watchStart = e.target.value; render(); } });
  let rt;
  window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (!$('dash').hidden) render(); }, 200); });

  // ---------- Apple range ----------
  // Starts after the last gap of 45+ days without Watch heart data (e.g. an old Watch, or a break).
  function autoWatchStart(rows) {
    const worn = rows.filter((r) => r.worn).map((r) => r.date);
    if (!worn.length) return rows[0].date;
    let start = worn[0];
    for (let i = 1; i < worn.length; i++) if (daysBetween(worn[i - 1], worn[i]) > 45) start = worn[i];
    return start;
  }

  // ---------- building blocks ----------
  function section(title, ic, chip, sub) {
    const s = el('section', 'section');
    const h = el('div', 'section-head');
    if (ic) { const c = el('span', 'icon-chip ' + (chip || '')); c.appendChild(icon(ic)); h.appendChild(c); }
    h.appendChild(el('h2', null, title));
    if (sub) h.appendChild(el('span', 'fine', sub));
    s.appendChild(h);
    $('sections').appendChild(s);
    return s;
  }
  function tile(parent, variant, ic, title, value, unit, sub, subClass) {
    const t = el('div', 'tile ' + variant);
    const ti = el('div', 'ticon'); ti.appendChild(icon(ic)); t.appendChild(ti);
    t.appendChild(el('h3', null, title));
    const big = el('div', 'big', value);
    if (unit) big.appendChild(el('small', null, unit));
    t.appendChild(big);
    if (sub) t.appendChild(el('div', 'sub ' + (subClass || ''), sub));
    parent.appendChild(t);
  }
  let pending = [];
  const later = (fn) => pending.push(fn);
  function chartCard(parent, title, sub) {
    const c = el('div', 'card');
    c.appendChild(el('h3', 'ctitle', title));
    if (sub) c.appendChild(el('p', 'csub', sub));
    const box = el('div', 'chart');
    c.appendChild(box);
    parent.appendChild(c);
    return box;
  }
  function table(parent, title, cols, rows, notes) {
    const c = el('div', 'card');
    if (title) c.appendChild(el('h3', 'ctitle', title));
    const wrap = el('div', 'table-wrap');
    const t = el('table');
    const tr = el('tr');
    cols.forEach((h) => tr.appendChild(el('th', null, h)));
    const th = el('thead'); th.appendChild(tr); t.appendChild(th);
    const tb = el('tbody');
    rows.forEach((r) => { const row = el('tr'); r.forEach((v) => row.appendChild(el('td', null, v))); tb.appendChild(row); });
    t.appendChild(tb); wrap.appendChild(t); c.appendChild(wrap);
    if (notes && notes.length) { const ul = el('ul', 'notes'); notes.forEach((n) => ul.appendChild(el('li', null, n))); c.appendChild(ul); }
    parent.appendChild(c);
    return c;
  }
  function stats(rows, f, d) {
    const v = vals(rows, f);
    return v.length ? [fmt(d3.mean(v), d), fmt(d3.min(v), d), fmt(d3.max(v), d), String(v.length)] : ['—', '—', '—', '0'];
  }
  // Monthly means for long ranges
  function monthly(rows, f) {
    return d3.groups(rows.filter((r) => Number.isFinite(r[f])), (r) => r.date.slice(0, 7))
      .filter(([, g]) => g.length >= 5)
      .map(([m, g]) => ({ date: m + '-01', v: d3.mean(g, (r) => r[f]) }))
      .sort((a, b) => d3.ascending(a.date, b.date));
  }

  const drawIn = (fn, box, opts) => later(() => fn(box, opts));

  // ---------- render ----------
  function render() {
    $('landing').hidden = true; $('dash').hidden = false;
    $('add-btn').hidden = $('clear-btn').hidden = false;
    $('sections').replaceChildren();
    $('hero').replaceChildren();
    Charts.hideTip();

    let apple = [];
    if (state.apple) {
      const last = state.apple[state.apple.length - 1].date; // export day is partial: left out
      state.appleLast = addDays(last, -1);
      if (!state.watchStart) state.watchStart = autoWatchStart(state.apple);
      apple = state.apple.filter((r) => r.date >= state.watchStart && r.date <= state.appleLast);
      $('range-wrap').hidden = false;
      $('watch-start').value = state.watchStart;
      $('watch-start').max = state.appleLast;
    } else $('range-wrap').hidden = true;
    const fitbit = state.fitbit || [];

    // header
    renderHero(apple, fitbit);
    if (apple.length) renderApple(apple);
    if (fitbit.length) renderFitbit(fitbit);
    if (apple.length && fitbit.length) renderCompare(apple, fitbit);
    renderSleep(apple, fitbit);
    const jobs = pending; pending = [];
    requestAnimationFrame(() => jobs.forEach((f) => f()));
  }


  function renderHero(apple, fitbit) {
    const src = apple.length ? apple : fitbit.filter((r) => r.date > addDays(fitbit[fitbit.length - 1].date, -30));
    const who = apple.length ? 'Apple Watch' : 'Fitbit';
    const h = el('div', 'hero');
    const NS = 'http://www.w3.org/2000/svg';
    const rings = document.createElementNS(NS, 'svg');
    rings.setAttribute('class', 'rings'); rings.setAttribute('viewBox', '0 0 380 380'); rings.setAttribute('aria-hidden', 'true');
    [[190, 190, 150], [250, 140, 70], [120, 260, 46], [300, 280, 24]].forEach(([cx, cy, r]) => {
      const c = document.createElementNS(NS, 'circle'); c.setAttribute('cx', cx); c.setAttribute('cy', cy); c.setAttribute('r', r); rings.appendChild(c);
    });
    h.appendChild(rings);
    const main = el('div', 'hero-main');
    const lab = el('div', 'label'); lab.append(icon('heart'), document.createTextNode('Resting heart rate'));
    const num = el('div', 'num', fmt(mean(src, 'rhr'))); num.appendChild(el('small', null, 'bpm'));
    main.append(lab, num, el('div', 'sub', `${who} average · ${fmtShort(src[0].date)} – ${fmtShort(src[src.length - 1].date)}`));
    const side = el('div', 'hero-side');
    const stat = (ic, v, unit, k) => { const d = el('div', 'hero-stat'); const vv = el('div', 'v', v); if (unit) vv.appendChild(el('small', null, unit)); const kk = el('div', 'k'); kk.append(icon(ic), document.createTextNode(k)); d.append(vv, kk); side.appendChild(d); };
    stat('moon', fmt(mean(src, 'sleep')), 'h', 'sleep');
    stat('pulse', fmt(mean(src, 'hrv'), 0), 'ms', 'HRV');
    stat('steps', fmt(mean(src, 'steps'), 0), '', 'steps');
    h.append(main, side);
    $('hero').appendChild(h);
  }

  function renderApple(rows) {
    const s = section('Apple Watch', 'watch', 'lav', `${fmtShort(rows[0].date)} – ${fmtShort(rows[rows.length - 1].date)}`);
    const tiles = el('div', 'tiles'); s.appendChild(tiles);
    const rhr = vals(rows, 'rhr'), hrv = vals(rows, 'hrv');
    tile(tiles, 'lav', 'heart', 'Resting heart rate', fmt(mean(rows, 'rhr')), 'bpm', rhr.length ? `Range ${fmt(d3.min(rhr), 0)}–${fmt(d3.max(rhr), 0)}` : '');
    tile(tiles, 'lav', 'pulse', 'HRV (SDNN)', fmt(mean(rows, 'hrv')), 'ms', hrv.length ? `Range ${fmt(d3.min(hrv), 0)}–${fmt(d3.max(hrv), 0)}` : '');
    tile(tiles, 'lav', 'moon', 'Sleep', fmt(mean(rows, 'sleep')), 'h', `Average of ${vals(rows, 'sleep').length} tracked nights`);
    tile(tiles, 'lav', 'steps', 'Steps', fmt(mean(rows, 'steps'), 0), '', 'Daily average, phone or Watch');
    const g = el('div', 'grid2'); s.appendChild(g);
    const from = rows[0].date, to = rows[rows.length - 1].date;
    drawIn(Charts.line, chartCard(g, 'Resting heart rate'), { series: [{ name: 'Watch', color: COLORS.watch, points: pts(rows, 'rhr') }], unit: 'bpm', label: 'Daily resting heart rate from Apple Watch' });
    drawIn(Charts.line, chartCard(g, 'HRV (SDNN)'), { series: [{ name: 'Watch', color: COLORS.watch, points: pts(rows, 'hrv') }], unit: 'ms', label: 'Daily HRV from Apple Watch' });
    drawIn(Charts.bars, chartCard(g, 'Sleep by night', 'Gaps are nights without the Watch.'), { series: [{ name: 'Watch', color: COLORS.watch, points: pts(rows, 'sleep') }], from, to, unit: 'h', label: 'Hours of sleep per night from Apple Watch' });
    drawIn(Charts.bars, chartCard(g, 'Steps by day'), { series: [{ name: 'Steps', color: COLORS.watch, points: pts(rows, 'steps') }], from, to, unit: 'steps', digits: 0, label: 'Daily steps' });
    const defs = [['Resting heart rate (bpm)', 'rhr', 1], ['HRV, SDNN (ms)', 'hrv', 1], ['Sleep (h)', 'sleep', 1], ['Deep sleep (h)', 'deep', 1], ['REM sleep (h)', 'rem', 1], ['Respiratory rate (/min)', 'resp', 1], ['Steps', 'steps', 0], ['Exercise minutes', 'exercise', 0], ['Active calories', 'kcal', 0], ['VO₂ max', 'vo2max', 1]];
    const notes = [];
    if (rows.length < 42) notes.push(`${rows.length} days is a starting baseline, not a trend: day-to-day swings are larger than any change you could spot this early.`);
    notes.push('Sleep and respiratory rate only cover nights you wore the Watch. The day this export was made is left out because it was incomplete.');
    table(s, 'Baseline', ['Metric', 'Average', 'Low', 'High', 'Days'], defs.map(([l, f, d]) => [l, ...stats(rows, f, d)]).filter((r) => r[4] !== '0'), notes);
  }

  function fitbitTrend(rows) {
    const first = rows[0].date, last = rows[rows.length - 1].date;
    if (daysBetween(first, last) < 150) return null;
    const early = rows.filter((r) => r.date < addDays(first, 92));
    const recent = rows.filter((r) => r.date > addDays(last, -42));
    const c = (f) => { const a = mean(early, f), b = mean(recent, f); return { early: a, recent: b, change: a === null || b === null ? null : b - a, n: vals(recent, f).length }; };
    return { early, recent, first, last, rhr: c('rhr'), sleep: c('sleep'), hrv: c('hrv'), readiness: c('readiness'), sleepScore: c('sleepScore'), deep: c('deep'), rem: c('rem'), steps: c('steps'), resp: c('resp') };
  }

  function renderFitbit(rows) {
    const first = rows[0].date, last = rows[rows.length - 1].date;
    const s = section('Fitbit', 'band', 'mint', `${fmtShort(first)} – ${fmtShort(last)}`);
    const trend = fitbitTrend(rows);
    const tiles = el('div', 'tiles'); s.appendChild(tiles);
    const recent = rows.filter((r) => r.date > addDays(last, -30));
    // lower resting HR is good; higher HRV, sleep and readiness are good
    const sub = (k, goodUp, unit, d = 1) => {
      if (!trend || trend[k].change === null) return [`Last 30 days`, ''];
      const ch = trend[k].change, good = goodUp ? ch >= 0 : ch <= 0;
      return [`${signed(ch, d)}${unit} vs first 3 months`, Math.abs(ch) < 0.05 ? '' : good ? 'up-good' : 'up-bad'];
    };
    let x;
    x = sub('rhr', false, ' bpm'); tile(tiles, 'mint', 'heart', 'Resting heart rate', fmt(mean(recent, 'rhr')), 'bpm', x[0], x[1]);
    x = sub('hrv', true, ' ms'); tile(tiles, 'mint', 'pulse', 'HRV (RMSSD)', fmt(mean(recent, 'hrv')), 'ms', x[0], x[1]);
    x = sub('sleep', true, ' h'); tile(tiles, 'mint', 'moon', 'Sleep', fmt(mean(recent, 'sleep')), 'h', x[0], x[1]);
    x = sub('readiness', true, '', 0); tile(tiles, 'mint', 'bolt', 'Readiness', fmt(mean(recent, 'readiness'), 0), '', x[0], x[1]);
    const long = daysBetween(first, last) >= 90;
    const g = el('div', 'grid2'); s.appendChild(g);
    const ser = (f) => [{ name: 'Fitbit', color: COLORS.fitbit, points: long ? monthly(rows, f) : pts(rows, f) }];
    const per = long ? 'by month' : 'by day';
    drawIn(Charts.line, chartCard(g, `Resting heart rate ${per}`), { series: ser('rhr'), unit: 'bpm', monthly: long, label: `Fitbit resting heart rate ${per}` });
    drawIn(Charts.line, chartCard(g, `Sleep ${per}`), { series: ser('sleep'), unit: 'h', monthly: long, label: `Fitbit sleep ${per}` });
    drawIn(Charts.line, chartCard(g, `HRV (RMSSD) ${per}`), { series: ser('hrv'), unit: 'ms', monthly: long, label: `Fitbit HRV ${per}` });
    drawIn(Charts.line, chartCard(g, `Readiness ${per}`), { series: ser('readiness'), unit: '', digits: 0, monthly: long, label: `Fitbit readiness ${per}` });
    if (trend) {
      const defs = [['Resting heart rate (bpm)', 'rhr', 1], ['Sleep (h)', 'sleep', 1], ['Deep sleep (h)', 'deep', 1], ['REM sleep (h)', 'rem', 1], ['HRV, RMSSD (ms)', 'hrv', 1], ['Readiness', 'readiness', 0], ['Sleep score', 'sleepScore', 0], ['Respiratory rate (/min)', 'resp', 1], ['Steps', 'steps', 0]];
      const notes = [`First 3 months = ${fmtShort(first)}–${fmtShort(addDays(first, 91))}. Last 6 weeks = ${fmtShort(addDays(last, -41))}–${fmtShort(last)}.`];
      const sd = d3.deviation(vals(trend.early, 'rhr'));
      if (sd && trend.rhr.change !== null && Math.abs(trend.rhr.change) > 2 * sd) notes.push(`The resting heart rate change (${signed(trend.rhr.change)} bpm) is more than twice its normal day-to-day swing (±${fmt(sd)} bpm), so it's likely a real change, not noise. Sleep, training, stress, alcohol and illness all move it.`);
      table(s, 'First 3 months vs last 6 weeks', ['Metric', 'First 3 months', 'Last 6 weeks', 'Change', 'Days'], defs.map(([l, f, d]) => [l, fmt(trend[f].early, d), fmt(trend[f].recent, d), signed(trend[f].change, d), String(trend[f].n)]).filter((r) => r[1] !== '—' || r[2] !== '—'), notes);
    }
  }


  // ---------- Sleep ----------
  const sumStages = (segs) => {
    const o = { deep: 0, light: 0, rem: 0, awake: 0 };
    segs.forEach((s) => { o[s[2]] += (s[1] - s[0]) / 3.6e6; });
    return o;
  };
  function renderSleep(apple, fitbit) {
    const byDev = { watch: new Map(apple.filter((r) => r.stages).map((r) => [r.date, r])), fitbit: new Map(fitbit.filter((r) => r.stages).map((r) => [r.date, r])) };
    if (!byDev.watch.size && !byDev.fitbit.size) return;
    const s = section('Sleep', 'moon', 'lav', 'Your nights, stage by stage');
    const body = el('div');
    s.appendChild(body);
    const draw = () => {
      body.replaceChildren();
      Charts.hideTip();
      const devs = ['watch', 'fitbit'].filter((d) => byDev[d].size);
      if (!state.sleepDevice || !byDev[state.sleepDevice].size) state.sleepDevice = devs[0];
      const map = byDev[state.sleepDevice];
      const dates = [...map.keys()].sort();
      if (!state.sleepNight || !map.has(state.sleepNight)) state.sleepNight = dates[dates.length - 1];
      const night = map.get(state.sleepNight);
      const lightLabel = state.sleepDevice === 'watch' ? 'Core' : 'Light';

      // controls
      const bar = el('div', 'sleep-controls');
      if (devs.length > 1) {
        const seg = el('div', 'segmented');
        devs.forEach((d) => {
          const b = el('button', 'seg' + (d === state.sleepDevice ? ' on' : ''));
          b.append(icon(d === 'watch' ? 'watch' : 'band'), document.createTextNode(d === 'watch' ? 'Apple Watch' : 'Fitbit'));
          b.setAttribute('aria-pressed', d === state.sleepDevice);
          b.addEventListener('click', () => { state.sleepDevice = d; draw(); });
          seg.appendChild(b);
        });
        bar.appendChild(seg);
      }
      const nav = el('div', 'night-nav');
      const idx = dates.indexOf(state.sleepNight);
      const prev = el('button', 'btn round'); prev.appendChild(icon('chev')); prev.classList.add('flip'); prev.setAttribute('aria-label', 'Previous night'); prev.disabled = idx <= 0;
      const next = el('button', 'btn round'); next.appendChild(icon('chev')); next.setAttribute('aria-label', 'Next night'); next.disabled = idx >= dates.length - 1;
      prev.addEventListener('click', () => { state.sleepNight = dates[idx - 1]; draw(); });
      next.addEventListener('click', () => { state.sleepNight = dates[idx + 1]; draw(); });
      const label = el('div', 'night-label', 'Night of ' + d3.utcFormat('%a %-d %b')(new Date(toMs(state.sleepNight))));
      nav.append(prev, label, next);
      bar.appendChild(nav);
      body.appendChild(bar);

      // night card: hypnogram + stage totals
      const segs = night.stages;
      const tot = sumStages(segs);
      const asleep = tot.deep + tot.light + tot.rem;
      const card = el('div', 'card sleep-night');
      const head = el('div', 'sleep-head');
      const big = el('div', 'sleep-total');
      big.append(el('span', 'v', fmt(asleep)), el('small', null, 'h asleep'));
      const fmtClock = d3.utcFormat('%-I:%M %p');
      head.append(big, el('div', 'sleep-window', `${fmtClock(new Date(segs[0][0]))} – ${fmtClock(new Date(d3.max(segs, (x) => x[1])))}`));
      card.appendChild(head);
      const box = el('div', 'chart');
      card.appendChild(box);
      const legend = el('div', 'stage-legend');
      [['deep', 'Deep'], ['light', lightLabel], ['rem', 'REM'], ['awake', 'Awake']].forEach(([k, n]) => {
        const it = el('div', 'stage');
        const sw = el('i', 'sw'); sw.style.background = Charts.STAGE_COLORS[k];
        const txt = el('div');
        txt.append(el('div', 'k', n));
        const v = el('div', 'v', `${Math.round(tot[k] * 60)} min`);
        const pct = k === 'awake' ? '' : ` · ${Math.round((tot[k] / asleep) * 100)}%`;
        v.appendChild(el('small', null, pct));
        txt.appendChild(v);
        it.append(sw, txt);
        legend.appendChild(it);
      });
      card.appendChild(legend);
      body.appendChild(card);

      // last 14 nights, stacked by stage; click a bar to open that night
      const recent = dates.slice(-14).map((d) => ({ date: d, ...sumStages(map.get(d).stages) }));
      const c2 = el('div', 'card');
      c2.append(el('h3', 'ctitle', 'Last 14 tracked nights'), el('p', 'csub', 'Tap a night to open it.'));
      const box2 = el('div', 'chart');
      c2.appendChild(box2);
      const avgN = (k) => d3.mean(recent, (r) => r[k]);
      const ul = el('ul', 'notes');
      ul.appendChild(el('li', null, `Average: ${fmt(avgN('deep'))} h deep, ${fmt(avgN('rem'))} h REM, ${fmt(avgN('light'))} h ${lightLabel.toLowerCase()}.`));
      ul.appendChild(el('li', null, 'Sleep cycles run about 90 minutes: deep sleep mostly early in the night, REM growing toward morning. Stage estimates from wrist devices are approximate.'));
      c2.appendChild(ul);
      body.appendChild(c2);

      const w = state.sleepDevice === 'watch' ? 'Apple Watch' : 'Fitbit';
      requestAnimationFrame(() => {
        Charts.hypno(box, { segs, lightLabel, label: `${w} sleep stages through the night` });
        Charts.stageBars(box2, { rows: recent, selected: state.sleepNight, label: `${w} sleep stages for the last 14 nights`, onPick: (d) => { state.sleepNight = d; draw(); } });
      });
    };
    draw();
  }

  function renderCompare(apple, fitbit) {
    const from = apple[0].date, to = apple[apple.length - 1].date;
    const fb = new Map(fitbit.map((r) => [r.date, r]));
    const s = section('Watch vs Fitbit', 'compare', '', 'Days both devices recorded');
    const g = el('div', 'grid2'); s.appendChild(g);
    drawIn(Charts.bars, chartCard(g, 'Sleep by night, both devices', 'Empty days had neither device on overnight.'), {
      series: [{ name: 'Apple Watch', color: COLORS.watch, points: pts(apple, 'sleep') }, { name: 'Fitbit', color: COLORS.fitbit, points: pts(fitbit.filter((r) => r.date >= from && r.date <= to), 'sleep') }],
      from, to, unit: 'h', label: 'Hours of sleep per night from each device',
    });
    drawIn(Charts.line, chartCard(g, 'Resting heart rate, both devices'), {
      series: [{ name: 'Apple Watch', color: COLORS.watch, points: pts(apple, 'rhr') }, { name: 'Fitbit', color: COLORS.fitbit, points: pts(fitbit.filter((r) => r.date >= from && r.date <= to), 'rhr') }],
      unit: 'bpm', label: 'Daily resting heart rate from each device',
    });
    const defs = [['Sleep (h)', 'sleep', 2], ['Resting heart rate (bpm)', 'rhr', 1], ['Steps', 'steps', 0]];
    const rows = defs.map(([l, f, d]) => {
      const pairs = apple.filter((r) => Number.isFinite(r[f]) && fb.has(r.date) && Number.isFinite(fb.get(r.date)[f])).map((r) => [r[f], fb.get(r.date)[f]]);
      if (!pairs.length) return [l, '—', '—', '—', '0'];
      const w = d3.mean(pairs, (p) => p[0]), b = d3.mean(pairs, (p) => p[1]);
      return [l, fmt(w, d), fmt(b, d), signed(w - b, d), String(pairs.length)];
    });
    table(s, 'Same-day averages', ['Metric', 'Watch', 'Fitbit', 'Watch − Fitbit', 'Days both'], rows, [
      'HRV isn\u2019t compared: the Watch reports SDNN and Fitbit reports RMSSD, which are different measures.',
      'Compare each device against itself over time; small offsets between devices are normal.',
    ]);
  }
})();
