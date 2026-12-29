/*
 * Local timing audit for ordered event logs. No dependencies or file/network I/O.
 * Internal time, offsets and residuals are in milliseconds. A is the reference
 * clock. An affine correction estimates a relative clock rate, not a causal lag.
 */
(function (host) {
  'use strict';

  const MAX_EVENTS = 20000;
  const EDGE_CAP = 250000;
  const MAX_RATE = 0.002; // 2000 ppm. Refuse to silently "repair" unit/rate errors.
  const EPS = 1e-7;
  const lower = (list, x, value) => {
    let l = 0, h = list.length;
    while (l < h) {
      const m = (l + h) >>> 1;
      if (value(list[m]) < x) l = m + 1;
      else h = m;
    }
    return l;
  };
  function median(values) {
    const n = values.length;
    if (!n) return NaN;
    values.sort((a, b) => a - b);
    return (values[n >>> 1] + values[(n - 1) >>> 1]) / 2;
  }
  function sample(xs, limit) {
    if (xs.length <= limit) return xs;
    return Array.from({length: limit}, (_, i) => xs[Math.round(i * (xs.length - 1) / (limit - 1))]);
  }
  function prepare(log, ref) {
    if (!Array.isArray(log) || log.length > MAX_EVENTS) throw new RangeError('event_count');
    const codes = new Map(), x = [];
    let last = -Infinity;
    for (let i = 0; i < log.length; i++) {
      const event = log[i];
      if (!event || typeof event.code !== 'string' || !event.code.trim()) throw new TypeError('event_code');
      if (!Number.isFinite(event.t) || Math.abs(event.t) > 1e11) throw new RangeError('event_time');
      if (event.t < last) throw new RangeError('event_order');
      last = event.t;
      x.push((event.t - ref) * 1000);
      if (!codes.has(event.code)) codes.set(event.code, []);
      codes.get(event.code).push(i);
    }
    return {log, codes, x, value: j => x[j]};
  }

  // A robust initial slope uses well-separated time points. Refine on central
  // residuals only. Do not adjust the rate on short runs or weak trends.
  function fit(points, tol) {
    if (!points.length) return null;
    const base = median(points.map(p => p.d));
    const constant = {off: base, rate: 0};
    const span = points[points.length - 1].x - points[0].x;
    if (points.length < 8 || span < 20000 - EPS) return constant;
    const s = sample(points, 49), slopes = [];
    for (let i = 0; i < s.length; i++) {
      for (let j = i + 1; j < s.length; j++) {
        const dx = s[j].x - s[i].x;
        if (dx >= span / 5) slopes.push((s[j].d - s[i].d) / dx);
      }
    }
    if (slopes.length < 6) return constant;
    let rate = median(slopes);
    let off = median(points.map(p => p.d - rate * p.x));
    const cutoff = Math.max(0.1, Math.min(2, tol * 0.15),
      4.5 * median(points.map(p => Math.abs(p.d - off - rate * p.x))));
    const keep = points.filter(p => Math.abs(p.d - off - rate * p.x) <= cutoff);
    if (keep.length < Math.max(8, 0.65 * points.length) ||
        keep[keep.length - 1].x - keep[0].x < Math.max(20000 - EPS, 0.65 * span)) return constant;
    const mx = keep.reduce((acc, p) => acc + p.x, 0) / keep.length;
    const md = keep.reduce((acc, p) => acc + p.d, 0) / keep.length;
    let xx = 0, xd = 0;
    for (const p of keep) {
      xx += (p.x - mx) ** 2;
      xd += (p.x - mx) * (p.d - md);
    }
    if (!xx) return constant;
    rate = xd / xx;
    off = md - rate * mx;
    const affineError = median(keep.map(p => Math.abs(p.d - off - rate * p.x)));
    const constantError = median(keep.map(p => Math.abs(p.d - base)));
    if (affineError >= 0.85 * constantError ||
        Math.abs(rate) * span < Math.max(0.5, affineError * 12 / Math.sqrt(keep.length))) return constant;
    return Math.abs(rate) <= MAX_RATE + 1e-12 ? {off, rate} : {...constant, unstable: true};
  }

  // Search a bounded sample of same-code time differences. Matching neighbouring
  // codes and irregular intervals increase a vote; unique codes get their own
  // candidate. Check alternate peaks instead of relying on the first trigger.
  function proposals(a, b, indices, limit, tol) {
    const span = a.x[a.x.length - 1], by = b.value;
    const width = Math.max(2, Math.min(25, tol), (limit + MAX_RATE * span) / 30000);
    const bins = [new Map(), new Map(), new Map()], anchors = [], seeds = [];
    function vote(map, x, d, weight) {
      const id = Math.round(d / width);
      let bin = map.get(id);
      if (!bin) {
        bin = {sx: 0, sd: 0, w: 0};
        map.set(id, bin);
      }
      bin.sx += x * weight;
      bin.sd += d * weight;
      bin.w += weight;
    }
    function add(off, rate) {
      if (Math.abs(off) <= limit + EPS && Math.abs(rate) <= MAX_RATE + 1e-12)
        seeds.push({off, rate});
    }
    function neighbor(i, j, step) {
      const k = i + step, l = j + step;
      if (!a.log[k] || !b.log[l] || a.log[k].code !== b.log[l].code) return 0;
      const dx = a.x[k] - a.x[i], dy = b.x[l] - b.x[j];
      return Math.abs(dx - dy) <= Math.max(4, Math.min(30, 1.5 * tol)) + MAX_RATE * Math.abs(dx) ? 1 : 0;
    }
    let total = 0;
    const slices = [];
    for (const i of indices) {
      const x = a.x[i], code = a.log[i].code, js = b.codes.get(code);
      if (!js) continue;
      const halo = limit + MAX_RATE * x + EPS;
      const lo = lower(js, x - halo, by), hi = lower(js, x + halo, by);
      if (hi <= lo) continue;
      if (js.length === 1 && a.codes.get(code).length === 1)
        anchors.push({x, d: b.x[js[0]] - x});
      total += hi - lo;
      slices.push({i, js, lo, hi});
    }
    const work = sample(slices, Math.max(48, Math.floor(900000 * slices.length / Math.max(1, total))));
    const local = [];
    for (const {i, js, lo, hi} of work) {
      const x = a.x[i];
      let unique = null, count = 0;
      for (let ix = lo; ix < hi; ix++) {
        const j = js[ix], d = b.x[j] - x;
        const q = neighbor(i, j, -1) + neighbor(i, j, 1);
        if (q === 2) { unique = d; count++; }
        const weight = q === 2 ? 12 : q === 1 ? 4 : 1;
        vote(bins[0], x, d, weight);
        if (x <= span / 4) vote(bins[1], x, d, weight);
        if (x >= 3 * span / 4) vote(bins[2], x, d, weight);
      }
      if (count === 1) local.push({x, d: unique});
    }
    for (const pts of [anchors, local]) {
      const m = fit(pts, tol);
      if (m) add(m.off, m.rate);
      if (pts.length >= 2) {
        const p = pts[0], q = pts[pts.length - 1];
        if (q.x - p.x >= 20000) {
          const rate = (q.d - p.d) / (q.x - p.x);
          add(p.d - rate * p.x, rate);
        }
      }
    }
    const peaks = bins.map((map, k) => Array.from(map.values())
      .sort((u, v) => v.w - u.w).slice(0, k ? 8 : 20)
      .map(p => ({x: p.sx / p.w, d: p.sd / p.w})));
    for (const p of peaks[0]) add(p.d, 0);
    for (const p of peaks[1]) {
      for (const q of peaks[2]) {
        if (q.x - p.x < 20000) continue;
        const rate = (q.d - p.d) / (q.x - p.x);
        add(p.d - p.x * rate, rate);
      }
    }
    if (slices.length) add(0, 0);
    return seeds;
  }

  function weight(residual, scale) {
    return 0.3 + 0.7 / (1 + (residual / scale) ** 2);
  }
  function evaluate(a, b, indices, model, gate, scale) {
    const points = [];
    let score = 0, last = -1, overlap = 0;
    for (const i of indices) {
      const x = a.x[i], y = x + model.off + model.rate * x;
      if (y >= b.x[0] - gate && y <= b.x[b.x.length - 1] + gate) overlap++;
      const js = b.codes.get(a.log[i].code);
      if (!js) continue;
      const k = lower(js, y, b.value);
      let j = js[k];
      if (k && js[k - 1] > last && (j === undefined || y - b.x[js[k - 1]] <= b.x[j] - y))
        j = js[k - 1];
      if (j === undefined || j <= last || Math.abs(b.x[j] - y) > gate + EPS) continue;
      last = j;
      points.push({i, j, x, d: b.x[j] - x});
      score += weight(b.x[j] - y, scale);
    }
    return {model, points, score, overlap};
  }
  // An exactly repeating source cannot identify absolute cycle numbers,
  // even if the other source happened to miss some of its pulses. Inspect
  // a bounded set of periods; the alternate-peak check below also handles
  // non-exact repetitions and sparse damage on both sides.
  function repeating(src, model, limit, tol, ratio) {
    const n = src.x.length;
    const dx = Math.max(0.25, Math.min(2, tol / 4));
    const group = src.codes.get(src.log[0].code);
    for (let k = 1; k < Math.min(group.length, 129); k++) {
      const step = group[k];
      if (step > n / 2 || n - step < 3) break;
      const period = src.x[step] - src.x[0];
      if (period <= EPS) continue;
      if (period * ratio > limit + Math.abs(model.off) + EPS) break;
      let i = 0;
      while (i + step < n && src.log[i].code === src.log[i + step].code &&
             Math.abs(src.x[i + step] - src.x[i] - period) <= dx + EPS) i++;
      if (i + step === n) return true;
    }
    return false;
  }
  function synchronize(a, b, limit, tol, gate, scale) {
    const all = a.x.map((_, i) => i);
    const rare = all.filter(i => a.codes.get(a.log[i].code).length === 1);
    const indices = Array.from(new Set([...sample(all, 768), ...sample(rare, 192)])).sort((i, j) => i - j);
    const seeds = proposals(a, b, indices, limit, tol), candidates = [], seen = new Set();
    const span = a.x[a.x.length - 1];
    for (const m of seeds) {
      const key = [m.off, m.off + m.rate * span].map(t => Math.round(t * 20)).join('/');
      if (seen.has(key)) continue;
      seen.add(key);
      const initial = evaluate(a, b, indices, m, gate, scale);
      const model = fit(initial.points, tol);
      if (!model || Math.abs(model.off) > limit + EPS) continue;
      candidates.push(evaluate(a, b, indices, model, gate, scale));
    }
    candidates.sort((a, b) => b.score - a.score);
    const best = candidates[0];
    if (!best || !best.points.length) return {};
    if (repeating(a, best.model, limit, tol, 1 + best.model.rate) ||
        repeating(b, best.model, limit, tol, 1)) return {competing: true};
    const pairs = new Map(best.points.map(p => [p.i, p.j]));
    for (const alt of candidates.slice(1)) {
      if (alt.score < best.score * 0.55) break;
      const shared = alt.points.filter(p => pairs.get(p.i) === p.j).length;
      if (shared > 0.8 * best.points.length) continue;
      const close = best.score - alt.score <= Math.max(1.05, best.score * 0.035);
      // Periodic trains can differ only by truncation at the edges. A slightly
      // larger overlap is insufficient evidence for one absolute cycle index.
      const periodic = alt.points.length >= 3 &&
        (alt.points.length + 0.5) / alt.overlap >= 0.94 * best.points.length / best.overlap &&
        (alt.score + 0.5) / alt.overlap >= 0.97 * best.score / best.overlap;
      if (close || periodic) return {competing: true};
    }
    return {model: best.model};
  }

  // Sparse weighted sequence alignment. Each possible edge joins two equal
  // codes inside the time gate. A prefix maximum indexed by B finds the best
  // strictly increasing chain. The reverse pass identifies near-tied chains.
  function align(a, b, m, gate, scale, checkTies) {
    const edges = [], n = b.x.length;
    for (let i = 0; i < a.x.length; i++) {
      const js = b.codes.get(a.log[i].code);
      if (!js) continue;
      const x = a.x[i], y = x + m.off + m.rate * x;
      for (let k = lower(js, y - gate - EPS, b.value); k < js.length && b.x[js[k]] <= y + gate + EPS; k++) {
        if (edges.length >= EDGE_CAP) return null;
        const j = js[k];
        edges.push({i, j, x, d: b.x[j] - x, w: weight(b.x[j] - y, scale), pred: -1, f: 0, r: 0});
      }
    }
    if (!edges.length) return {points: [], ambA: new Set(), ambB: new Set()};
    const tree = new Int32Array(n + 1);
    function sweep(reverse) {
      tree.fill(-1);
      const step = reverse ? -1 : 1;
      const field = reverse ? 'r' : 'f';
      const key = reverse ? e => n - e.j : e => e.j + 1;
      function best(k) {
        let id = -1;
        for (; k > 0; k -= k & -k) {
          const t = tree[k];
          if (t !== -1 && (id === -1 || edges[t][field] > edges[id][field])) id = t;
        }
        return id;
      }
      let start = reverse ? edges.length - 1 : 0;
      while (edges[start]) {
        let end = start;
        while (edges[end] && edges[end].i === edges[start].i) {
          const e = edges[end], pred = best(key(e) - 1);
          if (!reverse) e.pred = pred;
          e[field] = e.w + (pred < 0 ? 0 : edges[pred][field]);
          end += step;
        }
        for (let id = start; id !== end; id += step) {
          for (let k = key(edges[id]); k <= n; k += k & -k) {
            if (tree[k] < 0 || edges[tree[k]][field] < edges[id][field]) tree[k] = id;
          }
        }
        start = end;
      }
      return best(n);
    }
    const end = sweep(false), points = [], ambA = new Set(), ambB = new Set();
    for (let k = end; k >= 0; k = edges[k].pred) {
      points.push(edges[k]);
      edges[k].chosen = true;
    }
    points.reverse();
    if (checkTies) {
      sweep(true);
      const optimum = edges[end].f;
      const conflict = new Int32Array(points.length + 1);
      for (const e of edges) {
        if (e.chosen || optimum - (e.f + e.r - e.w) > 0.1 + EPS) continue;
        ambA.add(e.i); ambB.add(e.j);
        // Flag all selected edges displaced by this alternative, including
        // crossings when simultaneous distinct events arrive out of order.
        const from = Math.min(lower(points, e.i, p => p.i), lower(points, e.j, p => p.j));
        const to = Math.max(lower(points, e.i + 1, p => p.i), lower(points, e.j + 1, p => p.j));
        conflict[from]++; conflict[to]--;
      }
      let active = 0;
      points.forEach((p, k) => {
        active += conflict[k];
        if (active) { ambA.add(p.i); ambB.add(p.j); }
      });
      // File order cannot distinguish simultaneous, identical markers, even
      // if both sources happened to repeat them the same number of times.
      function repeated(src, ambiguous, key) {
        const paired = new Set(points.map(p => p[key]));
        for (const group of src.codes.values()) {
          for (let k = 0; k < group.length;) {
            let end = k + 1, found = paired.has(group[k]);
            while (end < group.length && src.x[group[end]] === src.x[group[k]]) {
              if (paired.has(group[end])) found = true;
              end++;
            }
            if (found && end - k > 1) for (let j = k; j < end; j++) ambiguous.add(group[j]);
            k = end;
          }
        }
      }
      repeated(a, ambA, 'i'); repeated(b, ambB, 'j');
      for (const p of points) {
        if (ambA.has(p.i) || ambB.has(p.j)) { ambA.add(p.i); ambB.add(p.j); }
      }
    }
    return {points, ambA, ambB};
  }

  function unstable(points, m, tol) {
    if (m.unstable) return true;
    const r = points.map(p => p.d - m.off - p.x * m.rate);
    const central = r.filter(v => Math.abs(v) <= Math.max(10, 2 * tol)).length;
    if (central < 3 || central < 0.65 * r.length) return true;
    if (points.length < 8) return false;
    const diffs = r.slice(1).map((v, i) => Math.abs(v - r[i]));
    const noise = median(diffs);
    const jump = Math.max(2, tol, 7 * noise);
    // Sustained steps are not drift. Compare local medians, not single spikes.
    const h = Math.min(16, Math.max(3, Math.floor(points.length / 12)));
    for (let k = h; k <= r.length - h; k++) {
      if (Math.abs(r[k] - r[k - 1]) < jump / 2) continue;
      if (Math.abs(median(r.slice(k, k + h)) - median(r.slice(k - h, k))) > jump + EPS)
        return true;
    }
    return false;
  }

  // If a clock step exceeds the pairing gate, it can disappear completely
  // from the matched residuals. Look for a displaced, internally consistent
  // sequence of identical codes in the gaps between consecutive matches.
  function displacedBlock(a, b, points, m, gate, tol) {
    const minimum = Math.max(3, Math.min(8, Math.ceil(0.02 * points.length)));
    let firstA = 0, firstB = 0;
    for (let k = 0; k <= points.length; k++) {
      const endA = k === points.length ? a.x.length : points[k].i;
      const endB = k === points.length ? b.x.length : points[k].j;
      if (Math.min(endA - firstA, endB - firstB) >= minimum) {
        const slack = Math.max(2, Math.min(20, tol));
        const change = endB - firstB - (endA - firstA);
        for (const shift of new Set([0, 1, -1, change, change + 1, change - 1])) {
          let count = 0, start = 0, initial = 0;
          for (let i = firstA + Math.max(0, -shift), j = firstB + Math.max(0, shift);
            i < endA && j < endB; i++, j++) {
            const r = b.x[j] - a.x[i] * (1 + m.rate) - m.off;
            if (a.log[i].code !== b.log[j].code || Math.abs(r) <= gate + EPS) {
              count = 0;
              continue;
            }
            if (!count || Math.abs(r - initial) > slack + MAX_RATE * (a.x[i] - start)) {
              count = 0; start = a.x[i]; initial = r;
            }
            if (++count >= minimum && a.x[i] > start) return true;
          }
        }
      }
      firstA = endA + 1;
      firstB = endB + 1;
    }
    return false;
  }

  function analyze(logA, logB, options = {}) {
    const {toleranceMs: tol = 10, maxOffsetMs: limit = 30000, offsetMs: fixed = null} = options;
    if (!Number.isFinite(tol) || tol < 0 || tol > 1000) throw new RangeError('toleranceMs');
    if (!Number.isFinite(limit) || limit < 0 || limit > 3600000) throw new RangeError('maxOffsetMs');
    const manual = fixed !== null;
    if (manual && (!Number.isFinite(fixed) || Math.abs(fixed) > 86400000)) throw new RangeError('offsetMs');
    const referenceSec = logA?.[0]?.t ?? 0;
    const a = prepare(logA, referenceSec), b = prepare(logB, referenceSec);
    const na = a.x.length, nb = b.x.length;
    const gate = Math.max(150, Math.min(1000, 12 * tol), 1.5 * tol);
    const scale = Math.max(2, Math.min(25, tol));
    const warnings = [];
    const blank = (i, j, status) => ({a: i, b: j, status, deltaMs: null, residualMs: null});
    function unresolved(reason) {
      if (!warnings.includes(reason)) warnings.push(reason);
      const items = [];
      for (let i = 0; i < na; i++)
        items.push(blank(i, null, b.codes.has(a.log[i].code) ? 'ambiguous' : 'missing'));
      for (let j = 0; j < nb; j++)
        items.push(blank(null, j, a.codes.has(b.log[j].code) ? 'ambiguous' : 'extra'));
      return {items, referenceSec, offsetMs: fixed, driftPpm: null, confidence: 'low',
        warnings, method: manual ? 'manual' : 'unresolved', windowMs: gate};
    }
    if (!na || !nb) return unresolved('no_pairs');
    // One floating-point rounding interval per timestamp. Unix timestamps
    // in seconds may lose fractions of a microsecond before subtraction.
    const precision = Number.EPSILON * 1000 * (
      Math.max(Math.abs(logA[0].t), Math.abs(logA[na - 1].t)) +
      Math.max(Math.abs(logB[0].t), Math.abs(logB[nb - 1].t)));
    let m = {off: fixed, rate: 0};
    if (!manual) {
      const search = synchronize(a, b, limit + precision, tol, gate + precision, scale);
      if (search.competing) return unresolved('competing_offsets');
      if (!search.model) return unresolved('no_pairs');
      m = search.model;
      const initial = align(a, b, m, gate + precision, scale, true);
      if (!initial) return unresolved('dense_events');
      if (!initial.points.length) return unresolved('no_pairs');
      m = fit(initial.points.filter(p => !initial.ambA.has(p.i) && !initial.ambB.has(p.j)), tol);
      if (!m) return unresolved('local_ambiguity');
      if (Math.abs(m.off) > limit + precision + EPS) return unresolved('offset_limit');
      m.off = Math.min(limit, Math.max(-limit, m.off));
    }
    const result = align(a, b, m, gate + precision, scale, true);
    if (!result) return unresolved('dense_events');
    const {points, ambA, ambB} = result;
    if (!points.length) return unresolved('no_pairs');
    if (ambA.size || ambB.size) warnings.push('local_ambiguity');
    const safe = points.filter(p => !ambA.has(p.i) && !ambB.has(p.j));
    const coverage = safe.length / Math.max(na, nb);
    if (!manual) {
      if (safe.length < 3 || new Set(safe.map(p => p.x)).size < 3 ||
          new Set(safe.map(p => b.x[p.j])).size < 3) return unresolved('few_pairs');
      if (coverage < 0.5) return unresolved('low_overlap');
      if (unstable(safe, m, tol) || displacedBlock(a, b, points, m, gate, tol))
        return unresolved('unstable_timing');
      if (Math.abs(m.off) >= limit - Math.min(tol, 0.05 * limit)) warnings.push('offset_limit');
      if (!m.rate) warnings.push('drift_unavailable');
    } else if (!safe.length) return unresolved('local_ambiguity');
    if (coverage < 0.75) warnings.push('low_overlap');
    if (safe.length < 8) warnings.push('few_pairs');

    const items = [];
    let i = 0, j = 0;
    function unmatched(stopI, stopJ) {
      while (i < stopI || j < stopJ) {
        if (j === stopJ || (i < stopI && a.x[i] * (1 + m.rate) + m.off <= b.x[j])) {
          items.push(blank(i, null, ambA.has(i) ? 'ambiguous' : 'missing'));
          i++;
        } else {
          items.push(blank(null, j, ambB.has(j) ? 'ambiguous' : 'extra'));
          j++;
        }
      }
    }
    for (const p of safe) {
      unmatched(p.i, p.j);
      const deltaMs = (b.log[j].t - a.log[i].t) * 1000;
      const residualMs = deltaMs - m.off - p.x * m.rate;
      const uncertainty = Number.EPSILON * 1000 * (Math.abs(logA[i].t) + Math.abs(logB[j].t));
      items.push({a: i, b: j, status: Math.abs(residualMs) <= tol + EPS + uncertainty ? 'ok' : 'late',
        deltaMs, residualMs});
      i++; j++;
    }
    unmatched(na, nb);
    const high = !manual && safe.length >= 12 && coverage >= 0.85 &&
      !warnings.some(w => w === 'local_ambiguity' || w === 'offset_limit') &&
      items.filter(v => v.status === 'ok').length >= 0.8 * safe.length;
    return {items, referenceSec, offsetMs: m.off, driftPpm: m.rate ? m.rate * 1e6 : null,
      confidence: high ? 'high' : 'medium', warnings,
      method: manual ? 'manual' : m.rate ? 'affine' : 'constant', windowMs: gate};
  }
  host.MarkerCore = {analyze};
})(globalThis);
