// Run with node --test tests/core.test.js. All events below are synthetic.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../core.js');
const {analyze} = globalThis.MarkerCore;

const log = (count, spec) => Object.freeze(Array.from({length: count}, (_, i) => {
  const [t, code] = spec(i);
  return Object.freeze({t, code: String(code), row: i + 9});
}));
const paired = r => r.items.filter(p => p.a !== null && p.b !== null);

test('Reject malformed, out-of-order or excessively large inputs before alignment', () => {
  const a = log(4, i => [i, i]);
  for (const invalid of [[{t: 1, code: ''}], [{t: 1, code: ' '}], [{t: NaN, code: 'x'}],
    [{t: Infinity, code: 'x'}], [{t: 1, code: 0}], [null], a.slice().reverse(), Array(20001)]) {
    assert.throws(() => analyze(a, invalid));
    assert.throws(() => analyze(invalid, a));
  }
  for (const options of [{toleranceMs: -1}, {toleranceMs: NaN}, {maxOffsetMs: Infinity},
    {maxOffsetMs: -1}, {offsetMs: '0'}, {offsetMs: false}, {offsetMs: -86400001}])
    assert.throws(() => analyze(a, a, options));
});

test('Empty and unmatched streams retain every source event without assigning a model', () => {
  const a = log(3, i => [i, 'a']), b = log(2, i => [i, 'A']);
  for (const [left, right] of [[a,b], [a,[]], [[],b], [[],[]]]) {
    const r = analyze(left, right);
    assert.equal(r.confidence, 'low');
    assert.equal(r.offsetMs, null);
    assert.equal(r.driftPpm, null);
    assert.equal(r.items.filter(p => p.status === 'missing').length, left.length);
    assert.equal(r.items.filter(p => p.status === 'extra').length, right.length);
    assert.deepEqual(r.warnings, ['no_pairs']);
  }
});

test('Constant model respects negative clocks, case, leading zeros and special object keys', () => {
  const labels = ['__proto__', 'a', 'A', '001', '1', 'constructor', 'toString', 'Stimulus / 1'];
  const a = log(8, i => [i - 12, labels[i]]);
  const b = log(8, i => [i - 12.75, labels[i]]);
  const r = analyze(a, b);
  assert.equal(r.method, 'constant');
  assert.equal(r.referenceSec, -12);
  assert.equal(r.offsetMs, -750);
  assert.equal(r.driftPpm, null);
  assert.equal(paired(r).length, 8);
  assert.ok(r.items.every(p => p.a === p.b && p.status === 'ok' && p.residualMs === 0));
});

test('Manual calibration does not silently replace the supplied constant with a fitted clock model', () => {
  const a = log(100, i => [i, i]), b = log(100, i => [i * 1.001 + 0.2, i]);
  const r = analyze(a, b, {offsetMs: 200, toleranceMs: 10, maxOffsetMs: 0});
  assert.equal(r.method, 'manual');
  assert.equal(r.offsetMs, 200);
  assert.equal(r.driftPpm, null);
  assert.equal(r.items.filter(p => p.status === 'ok').length, 11);
  assert.equal(r.items.filter(p => p.status === 'late').length, 89);
  const auto = analyze(a, b);
  assert.equal(auto.method, 'affine');
  assert.ok(Math.abs(auto.driftPpm - 1000) < 1e-6);
  assert.ok(auto.items.every(p => p.status === 'ok'));
});

test('The search bound includes the endpoints even on epoch-scale clocks', () => {
  const origin = 1700000000000;
  for (const sign of [1, -1]) {
    const a = log(64, i => [(origin + 123 * i) / 1000, i]);
    const b = log(64, i => [(origin + 123 * i + sign * 2) / 1000, i]);
    const r = analyze(a, b, {maxOffsetMs: 2});
    assert.equal(paired(r).length, a.length);
    assert.ok(Math.abs(r.offsetMs - sign * 2) <= 1e-3);
    assert.ok(Math.abs(r.offsetMs) <= 2);
    assert.ok(r.warnings.includes('offset_limit'));
    assert.equal(analyze(a, b, {maxOffsetMs: 1}).offsetMs, null);
  }
});

test('Out-of-gate events remain unmatched; duplicate absent codes stay missing', () => {
  const a = log(8, i => [i > 5 ? 7 : i, i > 5 ? 'absent' : i]);
  const b = log(6, i => [i === 2 ? i + 0.15 : i === 4 ? i - 0.151 : i, i]);
  const r = analyze(a, b, {offsetMs: 0});
  assert.equal(r.windowMs, 150);
  assert.equal(r.items.find(p => p.a === 2).status, 'late');
  assert.equal(r.items.find(p => p.a === 4).status, 'missing');
  assert.equal(r.items.find(p => p.b === 4).status, 'extra');
  assert.deepEqual(r.items.filter(p => p.status === 'missing').map(p => p.a), [4,6,7]);
});

test('Identical markers do not become unique when other labels occur between them', () => {
  const a = log(5, i => [[0,1,1,1,2][i], ['A','B','C','B','D'][i]]);
  const r = analyze(a, a, {offsetMs: 0});
  assert.deepEqual(paired(r).map(x => x.a), [0,2,4]);
  assert.equal(r.items.filter(p => p.status === 'ambiguous').length, 4);
});

test('Dense simultaneous pulses stop at the memory cap instead of truncating or pairing arbitrarily', () => {
  const a = log(501, () => [0, 'pulse']);
  const r = analyze(a, a, {offsetMs: 0});
  assert.ok(r.warnings.includes('dense_events'));
  assert.equal(r.confidence, 'low');
  assert.equal(r.items.length, 1002);
  assert.equal(paired(r).length, 0);
});

test('The documented 20,000 event limit is inclusive', () => {
  const a = log(20000, i => [i * 0.125, i]);
  const b = log(20000, i => [i * 0.125 - 0.375, i]);
  const r = analyze(a, b);
  assert.equal(r.offsetMs, -375);
  assert.equal(r.items.length, a.length);
  assert.ok(r.items.every((p, i) => p.a === i && p.b === i && p.status === 'ok'));
});

test('A short clock step beyond the gate cannot hide among apparently unmatched events', () => {
  const a = log(100, i => [i, i]);
  for (const start of [0, 43, 95]) {
    const b = log(100, i => [i + (i >= start && i < start + 5 ? 0.45 : 0.18), i]);
    const r = analyze(a, b);
    assert.equal(r.confidence, 'low');
    assert.ok(r.warnings.includes('unstable_timing'));
    assert.equal(paired(r).length, 0);
  }
  // A single out-of-gate event is a review item, without evidence of a step.
  const c = log(100, i => [i + (i === 22 ? 0.45 : 0.18), i]);
  assert.equal(paired(analyze(a, c)).length, 99);
});

test('Three same-code correspondences without three consistent times cannot establish a shift', () => {
  const a = log(3, i => [i, i]), b = log(3, i => [i + [-0.09, 0, 0.09][i], i]);
  const r = analyze(a, b);
  assert.equal(r.confidence, 'low');
  assert.equal(paired(r).length, 0);
});

// Independent exhaustive oracle for the fixed-model objective. Enumerate every
// increasing same-code chain, including the empty chain. At this scale the
// common edges of all chains within 0.1 of the optimum can be checked directly.
function exhaustive(a, b) {
  const chains = [];
  function visit(i, j, score, pairs) {
    chains.push({score, pairs});
    for (let p = i; p < a.length; ++p) {
      for (let q = j; q < b.length; ++q) {
        const ms = (b[q].t - a[p].t) * 1000;
        if (a[p].code !== b[q].code || Math.abs(ms) > 150 + 1e-7) continue;
        const weight = 0.3 + 0.7 / (1 + (ms / 10) ** 2);
        visit(p + 1, q + 1, score + weight, [...pairs, [p,q].join('/')]);
      }
    }
  }
  visit(0, 0, 0, []);
  const best = Math.max(...chains.map(c => c.score));
  const close = chains.filter(c => best - c.score <= 0.1 + 1e-7);
  return close[0].pairs.filter(p => close.every(c => c.pairs.includes(p)));
}

test('Fixed-model sparse matching agrees with all near-optimal chains in 256 small exhaustive cases', () => {
  let state = 950332;
  const rnd = n => ((state = (Math.imul(1664525, state) + 1013904223) >>> 0) >>> 8) % n;
  function randomLog() {
    let t = 0;
    return log(3 + rnd(4), () => [(t += 1 + rnd(72)) / 1000, rnd(2)]);
  }
  for (let i = 0; i < 256; i++) {
    const a = randomLog(), b = randomLog();
    const r = analyze(a, b, {offsetMs: 0});
    assert.deepEqual(paired(r).map(p => [p.a,p.b].join('/')), exhaustive(a,b), 'trial ' + i);
  }
});
