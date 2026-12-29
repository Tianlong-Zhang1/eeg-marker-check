// Independent ground-truth checks. No participant data, wall clock or third-party modules.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const confirmed = item => item.status === 'ok' || item.status === 'late';
const isIndex = (i, n) => Number.isInteger(i) && i >= 0 && i < n;
const close = (actual, expected, eps, description) =>
  assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) <= eps,
    description + ' | got ' + actual + ', expected ' + expected + ' ± ' + eps);

// Ground truth lives outside the objects supplied to the matcher. Source row numbers
// are deliberately unrelated to array indices and differ between recordings.
function series(times, codes, startRow = 19) {
  return Object.freeze(times.map((t, i) => Object.freeze({
    t, code: String(codes(i)), row: startRow + 3 * i,
  })));
}

function audit(a, b, options = {}) {
  require('../core.js');
  const { analyze } = globalThis.MarkerCore;
  const cfg = { toleranceMs: 10, maxOffsetMs: 30000, offsetMs: null, ...options };
  const result = analyze(a, b, cfg);
  const { items, offsetMs, driftPpm, referenceSec, confidence } = result;
  assert.ok(['low', 'medium', 'high'].includes(confidence));
  assert.ok(Array.isArray(result.warnings));
  for (const x of [offsetMs, driftPpm, referenceSec]) {
    assert.ok(x === null || Number.isFinite(x), 'Nonfinite model parameter');
  }
  const seenA = new Set();
  const seenB = new Set();
  const linked = [];
  for (const item of items) {
    const { a: i, b: j, status, deltaMs, residualMs } = item;
    assert.ok(['ok', 'late', 'missing', 'extra', 'ambiguous'].includes(status));
    assert.ok(i !== null || j !== null);
    for (const [idx, size, seen] of [[i, a.length, seenA], [j, b.length, seenB]]) {
      if (idx === null) continue;
      assert.ok(isIndex(idx, size));
      assert.ok(!seen.has(idx), 'Input used more than once');
      seen.add(idx);
    }
    if (status === 'missing') assert.equal(j, null);
    if (status === 'extra') assert.equal(i, null);
    if (i === null || j === null) {
      assert.equal(deltaMs, null);
      assert.equal(residualMs, null);
      assert.ok(!confirmed(item));
      continue;
    }
    linked.push(item);
    assert.equal(a[i].code, b[j].code);
    const difference = (b[j].t - a[i].t) * 1000;
    if (confirmed(item) || deltaMs !== null) close(deltaMs, difference, 1e-5, 'Raw B − A in ms');
    if (confirmed(item) || residualMs !== null) {
      assert.ok(Number.isFinite(offsetMs) && Number.isFinite(referenceSec));
      const trend = offsetMs + (a[i].t - referenceSec) * (driftPpm ?? 0) / 1000;
      close(residualMs, difference - trend, 1e-5, 'Signed residual in ms');
    }
    const uncertaintyMs = 1e-6 + Number.EPSILON * 1000 * (Math.abs(a[i].t) + Math.abs(b[j].t));
    if (status === 'ok') assert.ok(Math.abs(residualMs) <= cfg.toleranceMs + uncertaintyMs);
    if (status === 'late') assert.ok(Math.abs(residualMs) >= cfg.toleranceMs - uncertaintyMs);
  }
  assert.equal(seenA.size, a.length);
  assert.equal(seenB.size, b.length);
  linked.sort((p, q) => p.a - q.a);
  for (let i = 1; i < linked.length; ++i) {
    assert.ok(linked[i - 1].b < linked[i].b, 'Crossed event assignments');
  }
  if (confidence === 'low') assert.equal(items.filter(confirmed).length, 0);
  return result;
}

function rng(seed) {
  let state = seed >>> 0;
  return () => ((state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 4294967296);
}

// Timings are generated from a known affine clock and quantised to 1 kHz.
function scenario(seed, { n = 180, offset = 182, ppm = 110, sparseAnchors = true,
                         experimentalErrors = true, t0 = 20 } = {}) {
  const random = rng(seed);
  const times = [t0];
  const codes = [];
  for (let i = 0; i < n; ++i) {
    if (i) times.push(times[i - 1] + 0.75 + random() * 0.7);
    codes.push(sparseAnchors && i % 43 === 0 ? 'anchor-' + i : 'stim-' + Math.floor(random() ** 2 * 4));
  }
  const a = series(times, i => codes[i]);
  const observed = [];
  const missing = new Set(experimentalErrors ? [11, 74, 75, 141] : []);
  const excursions = new Map(experimentalErrors ? [[38, -32], [129, 52]] : []);
  for (let i = 0; i < n; ++i) {
    if (missing.has(i)) continue;
    const period = times[i] - t0;
    const ms = period * (1000 + ppm / 1000) + offset + (random() - 0.5) * 1.2 + (excursions.get(i) || 0);
    const t = t0 + Math.round(ms) / 1000;
    const substituted = experimentalErrors && i === 55;
    observed.push({ source: substituted ? null : i, t, code: substituted ? 'replacement' : codes[i] });
    if (substituted) missing.add(i);
    if (experimentalErrors && (i === 23 || i === 100)) {
      observed.push({ source: null, t: t + 0.35, code: i === 23 ? 'unrelated' : codes[i] });
    }
  }
  const b = series(observed.map(p => p.t), j => observed[j].code, 101);
  return { a, b, offset, ppm, truth: observed.map(p => p.source), missing, excursions };
}

function verifyScenario(fixture, result) {
  const { a, offset, ppm, truth, excursions, missing } = fixture;
  const { items, confidence, referenceSec, offsetMs, driftPpm } = result;
  assert.notEqual(confidence, 'low', 'Lost a well-supported alignment');
  const matched = items.filter(confirmed);
  assert.equal(matched.length, a.length - missing.size);
  for (const { a: i, b: j, status, residualMs } of matched) {
    assert.equal(i, truth[j], 'False positive at A index ' + i + ', B index ' + j);
    assert.equal(status, excursions.has(i) ? 'late' : 'ok');
    close(residualMs, excursions.get(i) || 0, 2.5, 'Injected jitter or excursion');
  }
  const byA = items.filter(x => x.status === 'missing').map(x => x.a).sort((x,y) => x-y);
  assert.deepEqual(byA, [...missing].sort((x,y) => x-y));
  const byB = items.filter(x => x.status === 'extra').map(x => x.b).sort((x,y) => x-y);
  assert.deepEqual(byB, truth.flatMap((s, j) => s === null ? [j] : []));
  const expectedOffset = offset + (referenceSec - a[0].t) * ppm / 1000;
  close(offsetMs, expectedOffset, 1.25, 'Affine offset');
  close(driftPpm, ppm, 10, 'Relative clock slope in ppm');
}

function* records() {
  for (const seed of [13, 97, 334, 905, 1271, 1487, 6510, 65537]) {
    for (const sign of [1, -1]) {
      yield scenario(seed, { offset: sign * (seed % 2 ? 172.5 : 8493), ppm: sign * 110 });
    }
  }
}

test('Fixture oracle verifies exact pair identities without the matcher', t => {
  const totals = { paired: 0, aOnly: 0, bOnly: 0, early: 0, late: 0 };
  let maxError = 0;
  for (const { a, b, offset, ppm, truth, excursions } of records()) {
    const unused = new Set(a.keys());
    for (let j = 0; j < b.length; ++j) {
      const error = i => (b[j].t - a[i].t) * 1000 - offset - (a[i].t - a[0].t) * ppm / 1000;
      const candidates = [];
      for (let i = 0; i < a.length; ++i) {
        if (a[i].code === b[j].code && Math.abs(error(i)) <= 150) candidates.push(i);
      }
      const source = truth[j];
      assert.deepEqual(candidates, source === null ? [] : [source]);
      if (source === null) { ++totals.bOnly; continue; }
      assert.ok(unused.delete(source));
      ++totals.paired;
      if (error(source) > 10) ++totals.late;
      if (error(source) < -10) ++totals.early;
      maxError = Math.max(maxError, Math.abs(error(source) - (excursions.get(source) ?? 0)));
    }
    totals.aOnly += unused.size;
  }
  assert.deepEqual(totals, { paired: 2800, aOnly: 80, bOnly: 48, early: 16, late: 16 });
  assert.ok(maxError <= 1.1 + 1e-6);
  t.diagnostic('Maximum time quantisation and jitter error ' + maxError.toFixed(3) + ' ms.');
});

test('Bundled TSV and one-based BrainVision example yield the published raw row identities', () => {
  require('../read.js');
  require('../demo.js');
  const { parse, extract } = globalThis.MarkerRead;
  const { a: log, b: markers, rate, truth } = globalThis.MarkerDemo;
  const read = input => extract(parse(input.text, input.filename), { rate, normalize: true });
  const source = read(log), recorded = read(markers);
  assert.equal(source.skipped, 0);
  assert.equal(recorded.skipped, 1);
  const a = source.events, b = recorded.events;
  assert.equal(a.length, 100);
  assert.equal(b.length, 100);
  const r = audit(a, b, { toleranceMs: truth.toleranceMs });
  const counts = { ok: 0, late: 0, missing: 0, extra: 0, ambiguous: 0 };
  for (const item of r.items) ++counts[item.status];
  assert.deepEqual(counts, { ok: 98, late: 1, missing: 1, extra: 1, ambiguous: 0 });
  for (const { status, aRow, bRow } of truth.anomalies) {
    const observed = r.items.find(x => x.status === status);
    assert.equal(a[observed.a]?.row ?? null, aRow);
    assert.equal(b[observed.b]?.row ?? null, bRow);
    if (status === 'late') close(observed.residualMs, 44, 2.5, 'Demo excursion');
  }
  close(r.offsetMs, 180 + 0.08 * r.referenceSec, 1, 'Demo clock offset');
  close(r.driftPpm, 80, 10, 'Demo clock slope');
});

test('Seeded repeated codes, missing runs, replacements, extra events, early and late excursions', t => {
  let count = 0, total = 0, largestSlopeError = 0;
  for (const f of records()) {
    const result = audit(f.a, f.b);
    verifyScenario(f, result);
    ++count;
    total += result.items.filter(confirmed).length;
    largestSlopeError = Math.max(largestSlopeError, Math.abs(result.driftPpm - f.ppm));
  }
  t.diagnostic(count + ' synthetic records, ' + total + ' verified pairs. Maximum slope error ' +
    largestSlopeError.toFixed(3) + ' ppm.');
});

test('An irregular stream can be identified even when each of four labels recurs', () => {
  const f = scenario(341, { sparseAnchors: false, ppm: -85, offset: 5782 });
  verifyScenario(f, audit(f.a, f.b));
});

test('A long irregular run can accumulate seconds of drift without slipping cycles', () => {
  const f = scenario(212, { n: 10000, sparseAnchors: false, ppm: 1200, offset: 1200 });
  verifyScenario(f, audit(f.a, f.b));
});

test('Changing to large absolute timestamps preserves pair identity and drift sign', () => {
  const f = scenario(4294, { t0: 1700000000, ppm: -90 });
  verifyScenario(f, audit(f.a, f.b));
});

test('Two or fewer shared events are insufficient evidence for automatic alignment', () => {
  for (const n of [1, 2]) {
    const a = series([1, 2.5].slice(0, n), i => i);
    const b = series([1.1, 2.6].slice(0, n), i => i);
    const r = audit(a,b);
    assert.equal(r.confidence, 'low');
    assert.equal(r.driftPpm, null);
  }
});

test('Many simultaneous codes at two instants do not establish twelve independent timings', () => {
  const times = Array.from({ length: 12 }, (_, i) => i < 6 ? 1 : 7);
  const a = series(times, i => i);
  const b = series(times.map(x => x + 0.18), i => i);
  assert.equal(audit(a,b).confidence, 'low');
});

test('Disjoint code alphabets and isolated accidental agreement cannot certify alignment', () => {
  const times = Array.from({ length: 55 }, (_, i) => i + 1);
  for (const shared of [0, 1, 2, 3]) {
    const a = series(times, i => 'left-' + i);
    const b = series(times.map(x => x + 0.5), i => (i < shared ? 'left-' : 'right-') + i);
    assert.equal(audit(a,b).confidence, 'low');
  }
});

test('Edgeless periodic trains can hide a whole-period shift even at zero residual', () => {
  for (const period of [1, 2, 3]) {
    for (const cut of [0, -period, period]) {
      const a = series(Array.from({ length: 120 }, (_, i) => i), i => i % period);
      const b = series(Array.from({ length: 120 + cut }, (_, i) => i + 0.181), i => i % period);
      const r = audit(a,b);
      assert.equal(r.confidence, 'low', 'Indistinguishable phases in periodic stream');
      assert.ok(r.warnings.length);
    }
  }
});

test('Near-periodic acquisition jitter does not supply a reliable phase anchor', () => {
  const a = series(Array.from({ length: 150 }, (_, i) => 0.5 * i), i => i % 2);
  const b = series(a.slice(2).map((x, i) => x.t + 0.2 + 0.0004 * Math.cos(i)), i => i % 2);
  assert.equal(audit(a,b).confidence, 'low');
});

test('Periodic ambiguity survives five interior drops and different capture boundaries', () => {
  // A covers latent trials 0…59. B begins one three-trial cycle earlier.
  // Source trial i has acquisition time i + 3.18 s. A tempting 0.18 s phase
  // produces more pairs, but assigns every real trial to the wrong source.
  const latent = Array.from({ length: 60 }, (_, i) => i - 3).filter(i => (i + 3) % 11 !== 5);
  const a = series(Array.from({ length: 60 }, (_, i) => i), i => i % 3);
  const b = series(latent.map(i => i + 3.18), j => (latent[j] + 3) % 3, 10);
  const r = audit(a,b);
  assert.equal(r.confidence, 'low', 'A whole-cycle shift has no independent phase anchor');
  const known = audit(a,b, { offsetMs: 3180 });
  assert.equal(known.items.filter(confirmed).length, 52);
  for (const x of known.items.filter(confirmed)) assert.equal(x.a, latent[x.b]);
});

test('Short repeating blocks remain phase-ambiguous after interior losses on either side', t => {
  let checks = 0;
  for (let period = 2; period <= 12; ++period) {
    for (let n = 3 * period; n <= 7 * period; n += 2) {
      const ticks = Array.from({ length: n }, (_, i) => i);
      const a = series(ticks, i => i % period);
      for (let count = 1; count <= 3; ++count) {
        const skip = Math.floor((n - count) / 2);
        const kept = ticks.filter(i => i < skip || i >= skip + count);
        const b = series(kept.map(x => x + 0.18), j => kept[j] % period, 34);
        const detail = 'period ' + period + ', n ' + n + ', removed ' + count;
        assert.equal(audit(a,b).confidence, 'low', 'Unresolved B omissions, ' + detail);
        assert.equal(audit(b,a).confidence, 'low', 'Unresolved A omissions, ' + detail);
        checks += 2;
      }
    }
  }
  assert.equal(checks, 990);
  t.diagnostic(checks + ' periodic cases checked in both input directions.');
});

test('An independently bounded sub-cycle offset can rule out whole-period shifts', () => {
  const times = Array.from({ length: 60 }, (_, i) => i);
  const a = series(times, () => 1);
  const b = series(times.map(x => x + 0.18), () => 1);
  const r = audit(a,b,{ maxOffsetMs: 400 });
  assert.equal(r.items.filter(x => x.status === 'ok').length, times.length);
  close(r.offsetMs, 180, 1e-5, 'Sub-cycle offset');
});

test('A tie between two same-code markers must not be silently resolved', () => {
  const times = Array.from({ length: 80 }, (_, i) => i + 1);
  for (const distance of [0, 0.003]) {
    const a = series(times, i => i);
    const b = series(times.flatMap((x,i) => i === 38 ?
      [x + 0.2 - distance, x + 0.2 + distance] : [x + 0.2]), i => i > 38 ? i - 1 : i);
    const r = audit(a,b);
    const candidate = r.items.find(x => x.a === 38);
    assert.equal(candidate.status, 'ambiguous');
    assert.ok(!r.items.some(x => (x.b === 38 || x.b === 39) && confirmed(x)));
  }
});

test('Repeated identical markers on both sides cannot be identified by row order alone', () => {
  const times = Array.from({ length: 60 }, (_, i) => i).flatMap(i => i === 23 ? [i, i] : [i]);
  const a = series(times, i => times[i]);
  const b = series(times.map(x => x + 0.18), i => times[i]);
  const r = audit(a,b);
  for (const x of r.items.filter(x => [23,24].includes(x.a) || [23,24].includes(x.b)))
    assert.equal(x.status, 'ambiguous');
  assert.equal(r.items.filter(confirmed).length, 59);
});

test('Manual zero offset is meaningful, including an inclusive decimal threshold', () => {
  const times = Array.from({ length: 64 }, (_, i) => i + 1);
  const a = series(times, i => i);
  const b = series(times.map((x, i) => x + [0.010, -0.010, 0.011, -0.011][i % 4]), i => i);
  const r = audit(a,b, { offsetMs: 0 });
  assert.equal(r.offsetMs, 0);
  assert.ok(r.driftPpm === 0 || r.driftPpm === null);
  assert.equal(r.items.filter(x => x.status === 'ok').length, 32);
  assert.equal(r.items.filter(x => x.status === 'late').length, 32);
});

test('Integer milliseconds at an epoch-scale time do not flip the inclusive tolerance', () => {
  const ms = 1700000000000;
  const ticks = Array.from({ length: 100 }, (_, i) => ms + i * 123);
  const a = series(ticks.map(x => x / 1000), i => i);
  for (const sign of [1, -1]) {
    const b = series(ticks.map((x, i) => (x + sign * (i < 80 ? 2 : 3)) / 1000), i => i);
    const r = audit(a,b,{ offsetMs: 0, toleranceMs: 2 });
    for (const item of r.items) assert.equal(item.status, item.a < 80 ? 'ok' : 'late');
  }
});

test('An explicit offset can disambiguate a periodic pulse train', () => {
  const times = Array.from({ length: 80 }, (_, i) => i);
  const a = series(times, () => 'pulse');
  const b = series(times.slice(1).map(x => x + 0.18), () => 'pulse');
  const r = audit(a,b, { offsetMs: 180 });
  assert.equal(r.items.find(x => x.a === 0).status, 'missing');
  assert.equal(r.items.filter(x => x.status === 'ok').length, 79);
  for (const x of r.items.filter(confirmed)) assert.equal(x.a, x.b + 1);
});

test('A user-supplied search bound cannot be silently expanded', () => {
  const times = Array.from({ length: 70 }, (_, i) => i + 1);
  const a = series(times, i => 'code-' + i);
  const b = series(times.map(x => x + 0.75), i => 'code-' + i);
  assert.equal(audit(a,b,{ maxOffsetMs: 100 }).confidence, 'low');
});

test('A 2% sampling-rate error is not a plausible small linear drift', () => {
  const times = Array.from({ length: 100 }, (_, i) => i + 1);
  const a = series(times, i => i);
  const b = series(times.map(x => x * 1.02 + 0.2), i => i);
  const r = audit(a,b);
  assert.notEqual(r.confidence, 'high');
  assert.ok(r.items.filter(x => x.status === 'ok').length < a.length / 2);
});

test('A clock step leaves visible evidence after a linear model', () => {
  const times = Array.from({ length: 160 }, (_, i) => i + 1);
  const a = series(times, i => i);
  const b = series(times.map((x, i) => x + (i < 80 ? 0.18 : 0.3)), i => i);
  const r = audit(a,b);
  assert.ok(r.items.filter(x => x.status === 'ok').length < a.length * 0.8);
});
