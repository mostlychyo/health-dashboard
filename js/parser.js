/*
 * Health export parsers. Runs in a Web Worker (or Node for tests).
 * Everything happens in memory on the user's own device; nothing is sent anywhere.
 *
 * Supported inputs:
 *  - Apple Health "Export All Health Data" zip (apple_health_export/export.xml)
 *  - Google Takeout zip with Google Health (Fitbit) data
 */
(function (root) {
  'use strict';

  const HOUR = 3600 * 1000;
  const pad = (n) => String(n).padStart(2, '0');
  const ymdUTC = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  const ymdLocal = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const num = (v) => {
    if (v === undefined || v === null || v === '') return null;
    const n = +v;
    return Number.isFinite(n) ? n : null;
  };

  // "2026-11-26 19:27:07 -0500" -> wall-clock ms (as if UTC) and real ms
  function appleWall(s) {
    return Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10), +s.slice(11, 13), +s.slice(14, 16), +s.slice(17, 19));
  }
  function appleReal(s) {
    const sign = s[20] === '-' ? -1 : 1;
    const off = sign * ((+s.slice(21, 23)) * 60 + (+s.slice(23, 25))) * 60000;
    return appleWall(s) - off;
  }
  // Night a sleep belongs to = calendar date of (local start - 12h), i.e. the evening it began.
  const nightFromWall = (wallMs) => ymdUTC(new Date(wallMs - 12 * HOUR));

  function attr(tag, name) {
    const key = ' ' + name + '="';
    const i = tag.indexOf(key);
    if (i < 0) return null;
    const j = tag.indexOf('"', i + key.length);
    return tag.slice(i + key.length, j);
  }

  // ---------------- Apple Health ----------------
  const APPLE_TYPES = new Set([
    'HKQuantityTypeIdentifierStepCount',
    'HKQuantityTypeIdentifierRestingHeartRate',
    'HKQuantityTypeIdentifierHeartRateVariabilitySDNN',
    'HKQuantityTypeIdentifierRespiratoryRate',
    'HKQuantityTypeIdentifierAppleExerciseTime',
    'HKQuantityTypeIdentifierActiveEnergyBurned',
    'HKQuantityTypeIdentifierVO2Max',
    'HKQuantityTypeIdentifierHeartRate',
    'HKCategoryTypeIdentifierSleepAnalysis',
  ]);

  function AppleParser() {
    const days = new Map();
    const nights = new Map();
    let buf = '';
    let inWorkout = false;
    let records = 0;
    const tagRe = /<(Record|Workout|\/Workout)\b/g;

    const day = (d) => {
      let o = days.get(d);
      if (!o) {
        o = { stepsWatch: 0, stepsPhone: 0, hasStepsW: false, hasStepsP: false, rhr: [0, 0], hrv: [0, 0], resp: [0, 0], vo2: [0, 0], exercise: 0, kcal: 0, worn: false };
        days.set(d, o);
      }
      return o;
    };

    function record(tag) {
      const type = attr(tag, 'type');
      if (!type || !APPLE_TYPES.has(type)) return;
      records++;
      const src = attr(tag, 'sourceName') || '';
      const watch = /watch/i.test(src);
      const start = attr(tag, 'startDate');
      if (!start) return;
      const value = attr(tag, 'value');
      const d = start.slice(0, 10);
      switch (type) {
        case 'HKQuantityTypeIdentifierStepCount': {
          const o = day(d), v = num(value) || 0;
          if (watch) { o.stepsWatch += v; o.hasStepsW = true; } else { o.stepsPhone += v; o.hasStepsP = true; }
          break;
        }
        case 'HKQuantityTypeIdentifierHeartRate':
          if (watch) day(d).worn = true;
          break;
        case 'HKCategoryTypeIdentifierSleepAnalysis': {
          if (!watch || !value) break;
          const asleep = value.indexOf('Asleep') >= 0, awake = /Awake$/.test(value);
          if (!asleep && !awake) break; // InBed is skipped
          const end = attr(tag, 'endDate');
          if (!end) break;
          const hrs = (appleReal(end) - appleReal(start)) / HOUR;
          if (!(hrs > 0)) break;
          const w0 = appleWall(start);
          const n = nightFromWall(w0);
          let o = nights.get(n);
          if (!o) { o = { Core: 0, Deep: 0, REM: 0, Unspecified: 0, segs: [] }; nights.set(n, o); }
          const stage = asleep ? value.replace('HKCategoryValueSleepAnalysisAsleep', '') : 'Awake';
          if (asleep) o[stage in o ? stage : 'Unspecified'] += hrs;
          o.segs.push([w0, w0 + hrs * HOUR, { Deep: 'deep', REM: 'rem', Awake: 'awake' }[stage] || 'light']);
          break;
        }
        default: {
          if (!watch) break;
          const v = num(value);
          if (v === null) break;
          const o = day(d);
          if (type.endsWith('RestingHeartRate')) { o.rhr[0] += v; o.rhr[1]++; }
          else if (type.endsWith('HeartRateVariabilitySDNN')) { o.hrv[0] += v; o.hrv[1]++; }
          else if (type.endsWith('RespiratoryRate')) { o.resp[0] += v; o.resp[1]++; }
          else if (type.endsWith('VO2Max')) { o.vo2[0] += v; o.vo2[1]++; }
          else if (type.endsWith('AppleExerciseTime')) o.exercise += v;
          else if (type.endsWith('ActiveEnergyBurned')) o.kcal += v;
        }
      }
    }

    return {
      push(text) {
        buf += text;
        tagRe.lastIndex = 0;
        let keepFrom = -1, lastEnd = 0, m;
        while ((m = tagRe.exec(buf))) {
          if (m[1] === '/Workout') { inWorkout = false; lastEnd = m.index + 10; continue; }
          const close = buf.indexOf('>', m.index);
          if (close < 0) { keepFrom = m.index; break; }
          const tag = buf.slice(m.index, close + 1);
          if (m[1] === 'Workout') inWorkout = !tag.endsWith('/>');
          else if (!inWorkout) record(tag); // records nested in workouts are duplicates of top-level ones
          lastEnd = close + 1;
          tagRe.lastIndex = close + 1;
        }
        buf = keepFrom >= 0 ? buf.slice(keepFrom) : buf.slice(Math.max(lastEnd, buf.length - 24));
      },
      finish() {
        const mean = (a) => (a[1] ? a[0] / a[1] : null);
        const all = new Set([...days.keys(), ...nights.keys()]);
        const rows = [];
        for (const date of [...all].sort()) {
          const o = days.get(date);
          const s = nights.get(date);
          const total = s ? s.Core + s.Deep + s.REM + s.Unspecified : 0;
          const r = { date };
          if (o) {
            const sw = o.hasStepsW ? o.stepsWatch : null, sp = o.hasStepsP ? o.stepsPhone : null;
            r.steps = sw === null && sp === null ? null : Math.round(Math.max(sw || 0, sp || 0)); // highest source ~ Apple's de-duplication
            r.rhr = mean(o.rhr); r.hrv = mean(o.hrv); r.resp = mean(o.resp); r.vo2max = mean(o.vo2);
            r.exercise = o.exercise || null; r.kcal = o.kcal ? Math.round(o.kcal) : null; r.worn = o.worn;
          }
          if (total >= 2) { r.sleep = total; r.deep = s.Deep; r.rem = s.REM; r.core = s.Core; r.stages = s.segs.sort((a, b) => a[0] - b[0]); }
          rows.push(r);
        }
        return { rows, records };
      },
    };
  }

  // ---------------- Google Health (Fitbit) Takeout ----------------
  function splitCsvLine(line) {
    if (line.indexOf('"') < 0) return line.split(',');
    const out = []; let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (q) {
        if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c;
      } else if (c === '"') q = true;
      else if (c === ',') { out.push(cur); cur = ''; } else cur += c;
    }
    out.push(cur);
    return out;
  }

  function CsvStream(onRow) {
    let buf = '', header = null;
    const line = (l) => {
      if (l.endsWith('\r')) l = l.slice(0, -1);
      if (!l) return;
      const cells = splitCsvLine(l);
      if (!header) { header = cells.map((h) => h.trim()); return; }
      const row = {};
      for (let i = 0; i < header.length; i++) row[header[i]] = cells[i];
      onRow(row);
    };
    return {
      push(text) {
        buf += text;
        let i;
        while ((i = buf.indexOf('\n')) >= 0) { line(buf.slice(0, i)); buf = buf.slice(i + 1); }
      },
      end() { if (buf) line(buf); buf = ''; },
    };
  }

  // Data Google Health copied in from Apple Health / phones is excluded, so nothing is counted twice.
  const isFitbitSource = (s) => !!s && !/health ?kit/i.test(s);
  const localDayOf = (ts) => ymdLocal(new Date(ts));
  const localNightOf = (ts) => ymdLocal(new Date(new Date(ts).getTime() - 12 * HOUR));
  const offsetMs = (o) => {
    const m = /^([+-])(\d\d):?(\d\d)$/.exec(o || '');
    return m ? (m[1] === '-' ? -1 : 1) * ((+m[2]) * 60 + (+m[3])) * 60000 : 0;
  };

  function GoogleParser() {
    const sleeps = [];
    const stages = new Map();
    const scores = new Map();
    const thirdParty = new Set();
    const rhr = new Map(), resp = new Map(), ready = new Map(), steps = new Map(), hrv = new Map();
    const addMean = (map, k, v) => { const a = map.get(k) || [0, 0]; a[0] += v; a[1]++; map.set(k, a); };
    let files = 0;

    const routes = [
      [/Google Health\/.*\/UserSleeps_[^/]*\.csv$/, (r) => sleeps.push(r)],
      [/Google Health\/.*\/UserSleepStages_[^/]*\.csv$/, (r) => {
        const mins = (Date.parse(r.sleep_stage_end) - Date.parse(r.sleep_stage_start)) / 60000;
        if (!(mins > 0)) return;
        const o = stages.get(r.sleep_id) || { segs: [] };
        o[r.sleep_stage_type] = (o[r.sleep_stage_type] || 0) + mins;
        const w0 = Date.parse(r.sleep_stage_start) + offsetMs(r.start_utc_offset);
        const t = r.sleep_stage_type;
        o.segs.push([w0, w0 + mins * 60000, t === 'DEEP' ? 'deep' : t === 'REM' ? 'rem' : /WAKE|AWAKE|RESTLESS/.test(t) ? 'awake' : 'light']);
        stages.set(r.sleep_id, o);
      }],
      [/Google Health\/.*\/UserSleepScores_[^/]*\.csv$/, (r) => scores.set(r.sleep_id, num(r.overall_score))],
      [/Google Health\/.*\/User3rdPartySleepAttributes\.csv$/, (r) => thirdParty.add(r.sleep_id)],
      [/Google Health\/.*\/Daily Resting Heart Rate\/[^/]*\.csv$/, (r) => {
        const v = num(r['beats per minute']);
        if (v !== null && isFitbitSource(r['data source'])) addMean(rhr, r.timestamp.slice(0, 10), v);
      }],
      [/Google Health\/.*\/Daily Respiratory Rate\/[^/]*\.csv$/, (r) => {
        const v = num(r['breaths per minute']);
        if (v !== null && isFitbitSource(r['data source'])) addMean(resp, r.timestamp.slice(0, 10), v);
      }],
      [/Google Health\/.*\/Daily Readiness\/[^/]*\.csv$/, (r) => {
        const v = num(r.score);
        if (v !== null && isFitbitSource(r['data source'])) addMean(ready, r.timestamp.slice(0, 10), v);
      }],
      [/Google Health\/.*\/Steps\/[^/]*\.csv$/, (r) => {
        const v = num(r.steps);
        if (v !== null && isFitbitSource(r['data source'])) steps.set(localDayOf(r.timestamp), (steps.get(localDayOf(r.timestamp)) || 0) + v);
      }],
      [/Google Health\/.*\/Heart Rate Variability\/[^/]*\.csv$/, (r) => {
        const v = num(r['root mean square of successive differences milliseconds']);
        if (v !== null && v > 0 && isFitbitSource(r['data source'])) addMean(hrv, localNightOf(r.timestamp), v);
      }],
    ];

    return {
      wants(name) { return routes.some(([re]) => re.test(name)); },
      open(name) {
        const route = routes.find(([re]) => re.test(name));
        files++;
        return CsvStream(route[1]);
      },
      finish() {
        // One main sleep per night: Fitbit's own sessions only, newest algorithm, longest.
        const best = new Map();
        for (const s of sleeps) {
          if (s.data_source !== 'DERIVED' || thirdParty.has(s.sleep_id)) continue;
          const mins = num(s.minutes_asleep);
          if (!(mins >= 120)) continue;
          const wall = Date.parse(s.sleep_start) + offsetMs(s.start_utc_offset);
          const night = nightFromWall(wall);
          const v2 = /v2/.test(s.algorithm_version || '') ? 1 : 0;
          const cur = best.get(night);
          if (!cur || v2 > cur.v2 || (v2 === cur.v2 && mins > cur.mins)) best.set(night, { id: s.sleep_id, mins, v2 });
        }
        const keys = new Set([...best.keys(), ...rhr.keys(), ...resp.keys(), ...ready.keys(), ...steps.keys(), ...hrv.keys()]);
        const mean = (map, k) => { const a = map.get(k); return a ? a[0] / a[1] : null; };
        const rows = [];
        for (const date of [...keys].sort()) {
          const r = { date, rhr: mean(rhr, date), resp: mean(resp, date), readiness: mean(ready, date), hrv: mean(hrv, date), steps: steps.has(date) ? steps.get(date) : null };
          const b = best.get(date);
          if (b) {
            const st = stages.get(b.id) || {};
            r.sleep = b.mins / 60; r.deep = (st.DEEP || 0) / 60; r.rem = (st.REM || 0) / 60; r.light = (st.LIGHT || 0) / 60;
            r.sleepScore = scores.has(b.id) ? scores.get(b.id) : null;
            if (st.segs) r.stages = st.segs.sort((a, c) => a[0] - c[0]);
          }
          rows.push(r);
        }
        return { rows, files };
      },
    };
  }

  // ---------------- Zip driver ----------------
  async function parseZip(file, fflate, onProgress) {
    const apple = AppleParser();
    const google = GoogleParser();
    let sawApple = false, sawGoogle = false, error = null;
    const uz = new fflate.Unzip();
    uz.register(fflate.UnzipInflate);
    uz.onfile = (f) => {
      const name = f.name;
      let sink = null;
      if (/(^|\/)export\.xml$/.test(name)) { sawApple = true; sink = apple; }
      else if (google.wants(name)) { sawGoogle = true; sink = google.open(name); }
      if (!sink) return; // other files are skipped without decompressing
      const dec = new TextDecoder();
      f.ondata = (err, chunk, final) => {
        if (err) { error = err; return; }
        sink.push(dec.decode(chunk, { stream: !final }));
        if (final && sink.end) sink.end();
      };
      f.start();
    };
    const reader = file.stream().getReader();
    let read = 0, lastTick = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      read += value.length;
      uz.push(value);
      if (error) throw error;
      if (onProgress && read - lastTick > 4e6) { lastTick = read; onProgress(read / file.size); }
    }
    uz.push(new Uint8Array(0), true);
    if (error) throw error;
    if (onProgress) onProgress(1);
    return {
      apple: sawApple ? apple.finish() : null,
      fitbit: sawGoogle ? google.finish() : null,
    };
  }

  root.HealthParser = { parseZip, AppleParser, GoogleParser };
})(typeof self !== 'undefined' ? self : globalThis);
