/* Marker Check · offline timing plot. The upper rail never assigns a residual to an unpaired event. */
(function (host) {
  'use strict';

  const NS = 'http://www.w3.org/2000/svg';
  const color = {ok: '#078675', late: '#c45221', missing: '#b74056', extra: '#6554bf', ambiguous: '#936315'};
  const tint = {late: '#fff0e5', missing: '#ffedf0', extra: '#f0edff', ambiguous: '#fff4ce'};
  const ink = '#516776', grid = '#dbe6e6', mint = '#e3f5f1';
  const sans = 'system-ui, -apple-system, "Segoe UI", "PingFang SC", sans-serif';
  const mono = 'ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace';
  const finite = Number.isFinite;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const pos = n => Math.round(n * 100) / 100;
  const number = (v, dp = 3, sign = false) => {
    if (!finite(v)) return '—';
    if (v === 0) return '0';
    const n = Math.abs(v);
    const text = n >= 1e8 || n < 10 ** -dp ? n.toExponential(2) : String(+n.toFixed(dp));
    return (v < 0 ? '−' : sign ? '+' : '') + text;
  };
  const niceStep = target => {
    const base = 10 ** Math.floor(Math.log10(target));
    return ([1, 2, 2.5, 5, 10].find(n => n * base >= target * .999999) || 10) * base;
  };
  function svg(parent, tag, attrs, text) {
    const node = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    if (text !== undefined) node.textContent = text;
    parent.appendChild(node);
    return node;
  }
  function html(parent, css, text) {
    const div = document.createElement('div');
    div.style.cssText = css;
    if (text !== undefined) div.textContent = text;
    parent.appendChild(div);
    return div;
  }

  function draw(el, options) {
    const {items, a, b, toleranceMs, offsetMs, referenceSec, driftPpm, english, onChoose} = options;
    const tr = (zh, en) => english ? en : zh;
    const names = {ok: tr('容差内', 'In tolerance'), late: tr('残差超限', 'Outside tolerance'),
      missing: tr('仅 A', 'A only'), extra: tr('仅 B', 'B only'), ambiguous: tr('待确认', 'Ambiguous')};
    el.replaceChildren();
    const wrap = html(el, 'position:relative;width:100%;min-width:0;line-height:1.3;break-inside:avoid;');
    // beforeprint can still report the desktop viewport. Use a stable A4 content width.
    const w = options.printing ? 670 : Math.max(240, Math.round(wrap.getBoundingClientRect().width || el.clientWidth || 720));
    const h = 248, small = w < 455;
    const root = svg(wrap, 'svg', {viewBox: '0 0 ' + w + ' ' + h, width: w, height: h,
      style: 'display:block;width:100%;height:auto;font-family:' + sans + ';user-select:none;outline-offset:2px;'});
    const text = (x, y, label, attrs = {}) => svg(root, 'text', {
      x, y, fill: ink, 'font-size': 11, 'font-weight': 500, ...attrs
    }, label);
    const line = (x1, y1, x2, y2, attrs = {}) => svg(root, 'line', {x1, y1, x2, y2, stroke: grid, ...attrs});
    const circ = (cx, cy, r, fill, attrs = {}) => svg(root, 'circle', {cx, cy, r, fill, ...attrs});
    const rect = (x, y, width, height, fill, rx = 0) => svg(root, 'rect', {x, y, width, height, fill, rx});
    const tol = finite(toleranceMs) && toleranceMs >= 0 ? toleranceMs : 0;
    const ref = finite(referenceSec) ? referenceSec : 0;
    const scale = 1 + (finite(driftPpm) ? driftPpm : 0) / 1e6;
    const canMap = finite(offsetMs) && scale > 0 && (scale === 1 || finite(referenceSec));
    const all = [], flags = [], matched = [], normal = [], late = [];
    let omitted = 0;
    items.forEach((item, index) => {
      const A = item.a == null ? null : a[item.a], B = item.b == null ? null : b[item.b];
      const t = A ? A.t : canMap && B ? ref + (B.t - ref - offsetMs / 1000) / scale : NaN;
      if (!finite(t)) { omitted++; return; }
      const pair = A && B && finite(item.residualMs) && ['ok', 'late'].includes(item.status);
      const status = pair || ['missing', 'extra'].includes(item.status) ? item.status : 'ambiguous';
      const p = {index, A, B, item, t, status, value: pair ? item.residualMs : null};
      all.push(p);
      if (pair) { matched.push(p); (status === 'ok' ? normal : late).push(p); }
      else flags.push(p);
    });
    if (!matched.length) {
      root.setAttribute('role', 'img');
      root.setAttribute('aria-label', tr('没有可绘制的配对残差', 'No paired residuals to plot'));
      rect(0, 9, w, h - 18, '#f6f9f9', 10);
      [0, 1].forEach(i => {
        const y = 57 + i * 25;
        line(w / 2 - 54, y, w / 2 + 54, y, {stroke: '#acc7c6', 'stroke-width': 1.5});
        for (let k = -2; k <= 2; k++) circ(w / 2 + k * 21 + (i ? 5 : -5), y, 3, '#61898a');
      });
      text(w / 2, 127, tr('没有可绘制的配对残差', 'No paired residuals to plot'),
        {'text-anchor': 'middle', 'font-size': 15, 'font-weight': 650, fill: '#263e50'});
      text(w / 2, 154, tr('请在下表核对源行和事件码。', 'Check source rows and codes below.'), {'text-anchor': 'middle', 'font-size': 12});
      text(w / 2, 187, 'A  ' + a.length + '    /    B  ' + b.length, {'text-anchor': 'middle', 'font-family': mono});
      return;
    }

    all.sort((p, q) => p.t - q.t || p.index - q.index);
    const first = all[0].t, last = all[all.length - 1].t;
    const span = last - first < 1e-9 ? 1 : last - first;
    // Relative ticks keep long clock timestamps legible and avoid subtracting two huge pixel values.
    const origin = Math.abs(first) >= Math.max(1000, span * 10) || Math.abs(first) >= 100000
      || Math.abs(first) > 1e3 * span ? (finite(a[0]?.t) ? a[0].t : first) : 0;
    let minX = first - origin, maxX = last - origin;
    if (last - first < 1e-9) { minX -= .5; maxX += .5; }
    let lo = -tol, hi = tol;
    for (const p of matched) { lo = Math.min(lo, p.value); hi = Math.max(hi, p.value); }
    if (lo === hi) { lo = -1; hi = 1; }
    const stepY = niceStep((hi - lo) / 6);
    const minY = Math.floor(lo / stepY - .12) * stepY;
    const maxY = Math.ceil(hi / stepY + .12) * stepY;
    const yTicks = Array.from({length: 1 + Math.round((maxY - minY) / stepY)}, (_, i) => {
      const value = minY + i * stepY;
      return Math.abs(value) < stepY * 1e-7 ? 0 : value;
    });
    const left = Math.max(33, 10 + 7 * Math.max(...yTicks.map(v => number(v, 8).length)));
    const right = w - (small ? 16 : 21);
    const stepX = niceStep(span / Math.max(2, Math.floor((right - left) / (small ? 57 : 77))));
    if (minX - Math.floor(minX / stepX) * stepX <= span * .13) minX = Math.floor(minX / stepX) * stepX;
    if (Math.ceil(maxX / stepX) * stepX - maxX <= span * .13) maxX = Math.ceil(maxX / stepX) * stepX;
    const top = flags.length >= 3 ? 52 : 38, bottom = 202;
    const X = v => pos(left + (v - minX) / (maxX - minX) * (right - left));
    const Y = v => pos(top + (maxY - v) / (maxY - minY) * (bottom - top));
    all.forEach(p => { p.x = X(p.t - origin); p.y = p.value === null ? 15 : Y(p.value); });
    rect(left, Y(tol), right - left, Y(-tol) - Y(tol), mint);
    let prevEdge = -Infinity;
    const startTick = Math.ceil(minX / stepX - 1e-8);
    for (let i = 0; i < 100; i++) {
      const v = (startTick + i) * stepX;
      if (v > maxX + stepX * 1e-8) break;
      const x = X(v), label = number(v, 8), half = label.length * 3.5;
      const mid = clamp(x, half + 1, w - half - 1);
      if (mid - half < prevEdge + 9) continue;
      prevEdge = mid + half;
      line(x, top, x, bottom, {'stroke-opacity': .7});
      text(mid, bottom + 18, label, {'text-anchor': 'middle', 'font-family': mono});
    }
    for (const v of yTicks) {
      const y = Y(v);
      line(left, y, right, y, {stroke: v ? grid : '#8abdb6', 'stroke-opacity': v ? .95 : 1});
      text(left - 8, y + 3.5, number(v, 8), {'text-anchor': 'end', 'font-family': mono});
    }
    if (tol > 0) for (const y of [Y(tol), Y(-tol)]) {
      line(left, y, right, y, {stroke: '#78bcaf', 'stroke-dasharray': '4 4'});
    }
    text(left - 8, 19, 'ms', {'text-anchor': 'end', 'font-family': mono, 'font-weight': 600});
    const tolerance = '±' + number(tol, 5) + ' ms';
    const tolW = tolerance.length * 7 + 25;
    const showTol = !small || flags.length === 0;
    if (showTol) {
      rect(right - tolW + 9, 10, 14, 9, mint, 2);
      line(right - tolW + 9, 14.5, right - tolW + 23, 14.5, {stroke: '#62ae9f'});
      text(right, 18.5, tolerance, {'text-anchor': 'end', 'font-family': mono, fill: '#247365'});
    }

    // Sparse unpaired events get individual callouts. Dense sets share a three-lane annotation rail.
    const boxes = [];
    const statuses = ['missing', 'extra', 'ambiguous'];
    const labelWidth = p => (english ? names[p.status].length * 6.8 : names[p.status].length * 12) + 29;
    const railEnd = right - (showTol ? tolW + 10 : 0);
    const byTime = flags.slice().sort((p, q) => p.t - q.t);
    const totalW = byTime.reduce((acc, p) => acc + labelWidth(p) + 5, 0);
    const sparse = flags.length <= 3 && totalW <= railEnd - left + 5;
    if (sparse) {
      let cursor = left, remaining = totalW;
      for (const p of byTime) {
        const width = labelWidth(p);
        const x = clamp(p.x - width / 2, cursor, railEnd - remaining + 5);
        cursor = x + width + 5;
        remaining -= width + 5;
        const c = color[p.status], tip = clamp(p.x, x + 8, x + width - 8);
        line(p.x, top - 4, p.x, bottom, {stroke: c, 'stroke-dasharray': '3 4', 'stroke-opacity': .46});
        line(tip, 25, p.x, top - 4, {stroke: c, 'stroke-opacity': .7});
        circ(p.x, top - 4, 2.5, c);
        rect(x, 3, width, 23, tint[p.status], 6);
        circ(x + 13, 14.5, 6, c);
        text(x + 13, 18, p.status === 'missing' ? '−' : p.status === 'extra' ? '+' : '?',
          {'font-size': 11, 'font-weight': 700, fill: 'white', 'text-anchor': 'middle'});
        text(x + 23, 18.5, names[p.status], {fill: c, 'font-size': 11.5, 'font-weight': 650});
        boxes.push({p, x, y: 3, w: width, h: 23});
      }
    } else {
      const active = statuses.filter(s => byTime.some(p => p.status === s));
      const labelWidth = Math.max(1, (railEnd - left) / active.length);
      active.forEach((s, i) => {
        const x = left + Math.min(english ? 75 : 64, labelWidth) * i;
        const y = top - 4 - (active.length - 1 - i) * 6;
        rect(x, 10, 6, 9, color[s], 2);
        const short = {missing: 'A', extra: 'B', ambiguous: '?'};
        text(x + 11, 18, labelWidth < 50 ? short[s] :
          s === 'ambiguous' && labelWidth < 73 ? tr('待查', 'Check') : names[s], {fill: color[s]});
        let path = '';
        for (const p of byTime) if (p.status === s) {
          p.y = y;
          path += 'M' + p.x + ' ' + (y - 2.5) + 'v5';
          if (byTime.length < 16) line(p.x, top, p.x, bottom, {stroke: color[s], 'stroke-dasharray': '3 4', 'stroke-opacity': .25});
        }
        svg(root, 'path', {d: path, stroke: color[s], 'stroke-width': 2.6});
      });
    }

    // Per-pixel min/max preserves the envelope of dense ordinary points. All outliers stay in the SVG.
    let visible = normal;
    if (normal.length > 3 * (right - left)) {
      const pixels = new Map();
      for (const p of normal) {
        const key = Math.round(p.x), mm = pixels.get(key);
        if (!mm) pixels.set(key, [p, p]);
        else if (p.value < mm[0].value) mm[0] = p;
        else if (p.value > mm[1].value) mm[1] = p;
      }
      visible = Array.from(pixels.values()).flatMap(([p, q]) => p === q ? [p] : [p, q]);
    }
    const radius = clamp(.39 * (right - left) / Math.max(1, visible.length), 1.4, 3.1);
    if (visible.length) {
      svg(root, 'path', {d: visible.map(p => 'M' + p.x + ' ' + p.y + 'h.01').join(''),
        stroke: color.ok, 'stroke-linecap': 'round', 'stroke-width': 2 * radius, fill: 'none'});
    }
    if (late.length) {
      const r = late.length > 100 ? 3 : 5;
      const d = late.map(p => 'M' + p.x + ' ' + pos(p.y - r) + 'l' + r + ' ' + r + ' -' + r + ' ' + r + ' -' + r + ' -' + r + 'Z').join('');
      svg(root, 'path', {d, fill: color.late, stroke: 'white', 'stroke-width': late.length > 100 ? .3 : 1});
      const extremes = late.slice().sort((p, q) => Math.abs(q.value) - Math.abs(p.value)).slice(0, small ? 1 : 3);
      for (const p of extremes) {
        const precision = Math.abs(+p.value.toFixed(2)) <= tol ? 7 : 2;
        const label = number(p.value, precision, true) + ' ms', width = label.length * 7 + 15;
        const y = clamp(p.y - 11, top - 5, bottom - 22);
        for (const dir of [1, -1]) {
          const x = dir === 1 ? p.x + 13 : p.x - 13 - width;
          if (x < left || x + width > right) continue;
          if (matched.some(q => q !== p && q.x >= x - 5 && q.x <= x + width + 5 && q.y > y - 4 && q.y < y + 26)) continue;
          if (boxes.some(b => b.x < x + width && b.x + b.w > x && b.y < y + 22 && b.y + b.h > y)) continue;
          line(p.x + dir * 5, p.y, p.x + dir * 14, y + 11, {stroke: '#dd9267'});
          rect(x, y, width, 22, tint.late, 5);
          text(x + width / 2, y + 15, label, {fill: color.late, 'text-anchor': 'middle', 'font-family': mono, 'font-weight': 650});
          boxes.push({p, x, y, w: width, h: 22});
          break;
        }
      }
    }
    const sampled = visible.length < normal.length;
    const plotted = sampled ? new Set(visible) : null;
    const footer = omitted ? tr(omitted + ' 条未映射', omitted + ' unmapped') :
      sampled ? tr('正常点抽样 ', 'OK sample ') + visible.length + ' / ' + normal.length :
      options.printing ? '' : small ? (flags.length ? tolerance : tr('点按标记', 'Select a mark')) :
        tr('选择标记查看源行', 'Select a mark to inspect source rows');
    const timeLabel = small && sampled && right - left < 218 ? (origin ? 'Δt A (s)' : 'A (s)') :
      origin ? tr('相对 A 首事件 (s)', 'From first A (s)') : tr('A 日志时间 (s)', 'A time (s)');
    text(left, 242, timeLabel, {'font-size': small ? 10 : 11});
    text(right, 242, footer, {'text-anchor': 'end', 'font-size': small ? 10 : 11});

    // One keyboard stop per chart, not per event. The data index always refers to the unsorted input.
    root.setAttribute('role', 'group');
    root.setAttribute('tabindex', '0');
    root.setAttribute('aria-label', tr('时间残差图。左右键查看标记，上下键查看异常，回车定位源行。',
      'Timing residuals. Left and right browse events, up and down browse flags, Enter opens a row.'));
    const ring = circ(0, 0, 7.5, 'none', {class: 'no-print', stroke: color.ok, 'stroke-width': 1.6, visibility: 'hidden', 'pointer-events': 'none'});
    const tip = html(wrap, 'display:none;position:absolute;pointer-events:none;z-index:2;box-sizing:border-box;max-width:95%;' +
      'background:#142e3d;color:#f5ffff;border-radius:9px;padding:10px 12px;font:12px/1.65 ' + sans +
      ';font-variant-numeric:tabular-nums;box-shadow:0 5px 20px #0b26372e;overflow-wrap:anywhere;');
    tip.className = 'no-print';
    tip.setAttribute('role', 'status');
    let current = null;
    function hide() {
      current = null;
      tip.style.display = 'none';
      ring.setAttribute('visibility', 'hidden');
    }
    function inspect(p) {
      if (!p) { hide(); return; }
      if (current === p) return;
      current = p;
      for (const [k, v] of Object.entries({cx: p.x, cy: p.value === null && sparse ? top - 4 : p.y,
        stroke: color[p.status], visibility: 'visible'})) ring.setAttribute(k, v);
      tip.replaceChildren();
      html(tip, 'font-weight:700;color:#fff;margin-bottom:3px;', names[p.status] +
        (p.value == null ? '' : '  ·  ' + number(p.value, 7, true) + ' ms'));
      for (const [side, ev] of [['A', p.A], ['B', p.B]]) if (ev) {
        const code = String(ev.rawCode ?? ev.code).replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, '');
        const summary = side + tr(' 第 ' + ev.row + ' 行', ' row ' + ev.row) + '   ·   ' + String(ev.t) + ' s';
        html(tip, 'color:#eff8fc;white-space:pre-wrap;', summary);
        html(tip, 'color:#bcd4d9;font:11px/1.5 ' + mono + ';white-space:pre-wrap;unicode-bidi:isolate;',
          tr('码 ', 'Code ') + (code.length > 30 ? code.slice(0, 29) + '…' : code));
      }
      if (finite(p.item.deltaMs)) html(tip, 'margin-top:3px;color:#bcd4d9;', 'B − A  ' + number(p.item.deltaMs, 7, true) + ' ms');
      tip.style.display = 'block';
      const x = p.x * wrap.clientWidth / w, y = p.y * wrap.clientHeight / h;
      const tw = tip.offsetWidth, th = tip.offsetHeight;
      tip.style.left = clamp(x + tw + 16 < wrap.clientWidth ? x + 14 : x - tw - 14, 0, wrap.clientWidth - tw) + 'px';
      tip.style.top = clamp(y - th * .5, 0, wrap.clientHeight - th) + 'px';
    }
    function hit(event) {
      const r = root.getBoundingClientRect();
      const x = (event.clientX - r.left) / r.width * w, y = (event.clientY - r.top) / r.height * h;
      for (const box of boxes) if (x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h) return box.p;
      let best = null, score = event.pointerType === 'touch' ? 20 ** 2 : 12 ** 2;
      let lo = 0, hi = all.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (all[mid].x < x - 20) lo = mid + 1;
        else hi = mid;
      }
      for (let i = lo; i < all.length && all[i].x <= x + 20; i++) {
        const p = all[i];
        if (plotted && p.status === 'ok' && !plotted.has(p)) continue;
        const dx = p.x - x;
        const dy = p.value === null && sparse ? top - 4 - y : p.y - y;
        const d = p.value === null && flags.length < 16 && y >= top && y <= bottom && Math.abs(dx) < 3
          ? dx * dx + 9 : dx * dx + dy * dy;
        if (d < score || d === score && p.status !== 'ok') { best = p; score = d; }
      }
      return best;
    }
    function choose(p) { if (p && typeof onChoose === 'function') { hide(); onChoose(p.index); } }
    root.addEventListener('pointermove', e => {
      if (e.pointerType === 'touch') return;
      const p = hit(e);
      root.style.cursor = p ? 'pointer' : 'default';
      inspect(p);
    });
    root.addEventListener('pointerleave', hide);
    root.addEventListener('click', e => choose(hit(e)));
    root.addEventListener('focus', () => { if (root.matches(':focus-visible')) inspect(all.find(p => p.status !== 'ok') || all[0]); });
    root.addEventListener('blur', hide);
    root.addEventListener('keydown', e => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const i = current ? all.indexOf(current) : -1;
      const n = all.length;
      switch (e.key) {
        case 'ArrowRight': inspect(all[(i + 1) % n]); break;
        case 'ArrowLeft': inspect(all[i <= 0 ? n - 1 : i - 1]); break;
        case 'ArrowDown': case 'ArrowUp': {
          const step = e.key === 'ArrowUp' ? -1 : 1;
          for (let j = 1; j <= n; j++) {
            const p = all[((i < 0 && step < 0 ? 0 : i) + step * j + n) % n];
            if (p.status !== 'ok') { inspect(p); break; }
          }
          break;
        }
        case 'Home': inspect(all[0]); break;
        case 'End': inspect(all[n - 1]); break;
        case 'Enter': case ' ': choose(current); break;
        case 'Escape': hide(); break;
        default: return;
      }
      e.preventDefault();
    });
  }
  host.MarkerChart = {draw};
})(globalThis);
