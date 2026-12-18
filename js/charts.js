/* Small d3 chart helpers. Dates are 'YYYY-MM-DD' strings handled as UTC midnight. */
(function () {
  'use strict';
  const tip = document.getElementById('tip');
  const parse = (s) => new Date(s + 'T00:00:00Z');
  const dayFmt = d3.utcFormat('%b %-d');
  const monFmt = d3.utcFormat('%b %Y');

  function showTip(e, text) {
    tip.textContent = text;
    tip.hidden = false;
    const r = tip.getBoundingClientRect();
    let x = e.clientX + 12, y = e.clientY - r.height - 10;
    if (x + r.width > window.innerWidth - 8) x = e.clientX - r.width - 12;
    if (y < 8) y = e.clientY + 16;
    tip.style.left = x + 'px';
    tip.style.top = y + 'px';
  }
  const hideTip = () => { tip.hidden = true; };

  function frame(el, label, H) {
    el.replaceChildren();
    const W = Math.max(260, el.clientWidth || 600);
    const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('role', 'img').attr('aria-label', label);
    return { svg, W, H };
  }

  function legend(el, series) {
    if (series.length < 2) return;
    const lg = document.createElement('div');
    lg.className = 'legend';
    for (const s of series) {
      const sp = document.createElement('span');
      const dot = document.createElement('i');
      dot.className = 'dot';
      dot.style.background = s.color;
      sp.append(dot, document.createTextNode(s.name));
      lg.appendChild(sp);
    }
    el.prepend(lg);
  }

  function fmtVal(v, unit, digits) {
    const s = Math.abs(v) >= 1000 ? d3.format(',.0f')(v) : d3.format(`.${digits}f`)(v);
    return unit ? `${s} ${unit}` : s;
  }

  /* opts: series [{name,color,points:[{date,v}]}], unit, digits, zero, monthly, label */
  function line(el, opts) {
    const series = opts.series.filter((s) => s.points.length);
    if (!series.length) { el.textContent = 'No data in this range.'; return; }
    const { svg, W, H } = frame(el, opts.label, 220);
    const m = { t: 16, r: 16, b: 26, l: 40 };
    const all = series.flatMap((s) => s.points.map((p) => ({ ...p, d: parse(p.date) })));
    const xExt = d3.extent(all, (p) => p.d);
    if (+xExt[0] === +xExt[1]) xExt[1] = new Date(+xExt[1] + 864e5);
    const x = d3.scaleUtc().domain(xExt).range([m.l + 6, W - m.r - 6]);
    const yExt = d3.extent(all, (p) => p.v);
    const pad = (yExt[1] - yExt[0]) * 0.25 || 2;
    const y = d3.scaleLinear().domain(opts.zero ? [0, yExt[1] + pad] : [yExt[0] - pad, yExt[1] + pad]).nice().range([H - m.b, m.t]);
    const tf = opts.monthly ? d3.utcFormat('%b') : dayFmt;
    const ticks = opts.monthly ? d3.utcMonth.every(W < 480 ? 2 : 1) : (W < 480 ? 4 : 7);
    svg.append('g').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).ticks(ticks).tickFormat(tf).tickSize(0).tickPadding(8));
    svg.append('g').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(4, Math.abs(yExt[1]) >= 1000 ? '~s' : null).tickSize(-(W - m.l - m.r)).tickPadding(6));
    for (const s of series) {
      const pts = s.points.map((p) => ({ ...p, d: parse(p.date) }));
      const ln = d3.line().x((p) => x(p.d)).y((p) => y(p.v));
      if (series.length === 1) {
        svg.append('path').datum(pts).attr('d', d3.area().x((p) => x(p.d)).y0(H - m.b).y1((p) => y(p.v))).style('fill', s.color).style('opacity', 0.05);
      }
      svg.append('path').datum(pts).attr('d', ln).style('fill', 'none').style('stroke', s.color).style('stroke-width', 2);
      svg.append('g').selectAll('circle').data(pts).join('circle')
        .attr('cx', (p) => x(p.d)).attr('cy', (p) => y(p.v)).attr('r', pts.length > 60 ? 2 : 3.5).style('fill', s.color)
        .on('pointermove', (e, p) => showTip(e, `${series.length > 1 ? s.name + ' · ' : ''}${(opts.monthly ? monFmt : dayFmt)(p.d)}: ${fmtVal(p.v, opts.unit, opts.digits ?? 1)}`))
        .on('pointerleave', hideTip);
    }
    if (series.length === 1) {
      const avg = d3.mean(series[0].points, (p) => p.v);
      svg.append('line').attr('class', 'avg').attr('x1', m.l).attr('x2', W - m.r).attr('y1', y(avg)).attr('y2', y(avg));
      svg.append('text').attr('class', 'avg-label').attr('x', W - m.r).attr('y', y(avg) - 5).attr('text-anchor', 'end').text('avg ' + fmtVal(avg, '', opts.digits ?? 1));
    }
    legend(el, series);
  }

  /* Bars by day; several series sit side by side. */
  function bars(el, opts) {
    const series = opts.series.filter((s) => s.points.length);
    if (!series.length) { el.textContent = 'No data in this range.'; return; }
    const { svg, W, H } = frame(el, opts.label, 220);
    const m = { t: 16, r: 12, b: 26, l: 44 };
    const dates = d3.utcDays(parse(opts.from), d3.utcDay.offset(parse(opts.to), 1)).map((d) => d3.utcFormat('%Y-%m-%d')(d));
    const x0 = d3.scaleBand().domain(dates).range([m.l, W - m.r]).paddingInner(0.2);
    const x1 = d3.scaleBand().domain(series.map((s) => s.name)).range([0, x0.bandwidth()]).padding(0.08);
    const max = d3.max(series.flatMap((s) => s.points), (p) => p.v);
    const y = d3.scaleLinear().domain([0, max * 1.1]).nice().range([H - m.b, m.t]);
    const every = Math.max(1, Math.ceil(dates.length / (W < 480 ? 4 : 8)));
    svg.append('g').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x0).tickValues(dates.filter((_, i) => i % every === 0)).tickFormat((d) => dayFmt(parse(d))).tickSize(0).tickPadding(8));
    svg.append('g').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(4, max >= 1000 ? '~s' : null).tickSize(-(W - m.l - m.r)).tickPadding(6));
    for (const s of series) {
      const bw = Math.max(1.5, x1.bandwidth());
      svg.append('g').selectAll('rect').data(s.points.filter((p) => x0(p.date) !== undefined)).join('rect')
        .attr('x', (p) => x0(p.date) + (x1(s.name) || 0)).attr('width', bw)
        .attr('y', (p) => y(p.v)).attr('height', (p) => y(0) - y(p.v)).attr('rx', Math.min(3, bw / 3)).style('fill', s.color)
        .on('pointermove', (e, p) => showTip(e, `${series.length > 1 ? s.name + ' · ' : ''}${dayFmt(parse(p.date))}: ${fmtVal(p.v, opts.unit, opts.digits ?? 1)}`))
        .on('pointerleave', hideTip);
    }
    if (series.length === 1) {
      const avg = d3.mean(series[0].points, (p) => p.v);
      svg.append('line').attr('class', 'avg').attr('x1', m.l).attr('x2', W - m.r).attr('y1', y(avg)).attr('y2', y(avg));
      svg.append('text').attr('class', 'avg-label').attr('x', W - m.r).attr('y', y(avg) - 5).attr('text-anchor', 'end').text('avg ' + fmtVal(avg, '', opts.digits ?? 1));
    }
    legend(el, series);
  }


  const STAGES = [['awake', 'Awake'], ['rem', 'REM'], ['light', 'Light'], ['deep', 'Deep']];
  const STAGE_COLORS = { awake: '#f2b8a2', rem: '#a99be0', light: '#8fd0bf', deep: '#111111' };
  const clock = d3.utcFormat('%-I:%M %p');

  /* Hypnogram: segs [[startWallMs, endWallMs, stage]] */
  function hypno(el, opts) {
    const segs = opts.segs;
    if (!segs || !segs.length) { el.textContent = 'No stage data for this night.'; return; }
    const labels = Object.fromEntries(STAGES);
    if (opts.lightLabel) labels.light = opts.lightLabel;
    const { svg, W, H } = frame(el, opts.label, 260);
    const m = { t: 10, r: 12, b: 28, l: 62 };
    const x = d3.scaleUtc().domain([segs[0][0], d3.max(segs, (s) => s[1])]).range([m.l, W - m.r]);
    const y = d3.scaleBand().domain(STAGES.map((s) => s[0])).range([m.t, H - m.b]).paddingInner(0.28);
    svg.append('g').selectAll('rect').data(STAGES).join('rect')
      .attr('x', m.l).attr('width', W - m.l - m.r).attr('y', (s) => y(s[0])).attr('height', y.bandwidth()).attr('rx', 10)
      .style('fill', '#f6f3ee');
    svg.append('g').selectAll('text').data(STAGES).join('text')
      .attr('x', 0).attr('y', (s) => y(s[0]) + y.bandwidth() / 2).attr('dy', '0.35em').text((s) => labels[s[0]]);
    // connectors show the path through the night
    const path = [];
    segs.forEach((s) => { path.push([x(s[0]), y(s[2]) + y.bandwidth() / 2]); path.push([x(s[1]), y(s[2]) + y.bandwidth() / 2]); });
    svg.append('path').attr('d', d3.line().curve(d3.curveStepAfter)(path)).style('fill', 'none').style('stroke', '#d8d2ca').style('stroke-width', 1);
    svg.append('g').selectAll('rect').data(segs).join('rect')
      .attr('x', (s) => x(s[0])).attr('width', (s) => Math.max(1.5, x(s[1]) - x(s[0])))
      .attr('y', (s) => y(s[2])).attr('height', y.bandwidth()).attr('rx', Math.min(6, y.bandwidth() / 3))
      .style('fill', (s) => STAGE_COLORS[s[2]])
      .on('pointermove', (e, s) => showTip(e, `${labels[s[2]]} · ${clock(new Date(s[0]))} – ${clock(new Date(s[1]))} · ${Math.round((s[1] - s[0]) / 60000)} min`))
      .on('pointerleave', hideTip);
    svg.append('g').attr('transform', `translate(0,${H - m.b + 6})`).call(d3.axisBottom(x).ticks(d3.utcHour.every(W < 480 ? 2 : 1)).tickFormat(d3.utcFormat('%-I %p')).tickSize(0).tickPadding(6));
  }

  /* Stacked stage bars per night; onPick(date) when a bar is clicked */
  function stageBars(el, opts) {
    const rows = opts.rows;
    if (!rows.length) { el.textContent = 'No nights with stage data.'; return; }
    const { svg, W, H } = frame(el, opts.label, 220);
    const m = { t: 10, r: 8, b: 26, l: 30 };
    const keys = ['deep', 'light', 'rem', 'awake'];
    const x = d3.scaleBand().domain(rows.map((r) => r.date)).range([m.l, W - m.r]).padding(0.28);
    const y = d3.scaleLinear().domain([0, Math.max(9, d3.max(rows, (r) => keys.reduce((a, k) => a + r[k], 0)))]).range([H - m.b, m.t]);
    svg.append('g').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(4).tickFormat((d) => d + 'h').tickSize(-(W - m.l - m.r)).tickPadding(6));
    const every = Math.max(1, Math.ceil(rows.length / (W < 480 ? 4 : 7)));
    svg.append('g').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).tickValues(rows.map((r) => r.date).filter((_, i) => i % every === 0)).tickFormat((d) => dayFmt(parse(d))).tickSize(0).tickPadding(8));
    const stack = d3.stack().keys(keys)(rows);
    const g = svg.append('g');
    stack.forEach((layer) => {
      g.append('g').selectAll('rect').data(layer).join('rect')
        .attr('x', (d) => x(d.data.date)).attr('width', x.bandwidth())
        .attr('y', (d) => y(d[1])).attr('height', (d) => Math.max(0, y(d[0]) - y(d[1])))
        .style('fill', STAGE_COLORS[layer.key]).style('cursor', 'pointer')
        .style('opacity', (d) => (opts.selected && d.data.date !== opts.selected ? 0.35 : 1))
        .on('pointermove', (e, d) => showTip(e, `${dayFmt(parse(d.data.date))} · ${layer.key} ${(d.data[layer.key]).toFixed(1)} h`))
        .on('pointerleave', hideTip)
        .on('click', (e, d) => { hideTip(); opts.onPick && opts.onPick(d.data.date); });
    });
  }

  window.Charts = { line, bars, hypno, stageBars, hideTip, STAGE_COLORS };
})();
