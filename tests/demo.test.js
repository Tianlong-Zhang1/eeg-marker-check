// Run directly with node --test tests/demo.test.js. No dependencies or network.
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const dir = path.join(__dirname, '..');
const script = fs.readFileSync(path.join(dir, 'demo.js'), 'utf8');
function demo() {
  // Load the unmodified browser script without exposing node, DOM, IO or network APIs.
  const context = vm.createContext(Object.create(null));
  vm.runInContext(script, context, {timeout: 1000});
  return JSON.parse(JSON.stringify(context.MarkerDemo));
}
const {a, b, rate, truth} = demo();

test('the embedded example reproduces every distributed byte', () => {
  assert.deepEqual(demo(), {a, b, rate, truth});
  for (const file of [a, b]) {
    assert.deepEqual(Buffer.from(file.text), fs.readFileSync(path.join(dir, 'examples', file.filename)));
  }
  assert.deepEqual(truth, JSON.parse(fs.readFileSync(path.join(dir, 'examples', 'truth.json'), 'utf8')));
});

const log = a.text.trimEnd().split('\n');
const markers = b.text.trimEnd().split('\r\n');
const events = log.slice(1).map((line, i) => {
  const [onset, code] = line.split('\t');
  return {row: i + 2, t: Math.round(Number(onset) * 1000), code};
});
const records = markers.slice(10).map((line, i) => {
  const [, description, position] = line.split(',');
  return {row: i + 11, t: Number(position) - 1, code: description.slice(1).trim()};
});

test('the stimulus sequence has nonperiodic intervals, repeated codes and unique anchors', () => {
  assert.equal(log[0], 'onset\tvalue');
  assert.equal(events.length, 100);
  assert.equal(events.length, truth.stimulusCount);
  assert.equal(events[0].t, 1000);
  assert.equal(events.at(-1).t, 111227);
  const gaps = new Set();
  const frequencies = {};
  for (const [i, event] of events.entries()) {
    assert.match(log[i + 1], /^\d+\.\d{3}\t\d{2}$/);
    frequencies[event.code] = (frequencies[event.code] || 0) + 1;
    if (i !== 0) {
      const gap = event.t - events[i - 1].t;
      assert.ok(gap >= 800 && gap <= 1400);
      gaps.add(gap);
    }
  }
  assert.ok(gaps.size > 70);
  assert.deepEqual(frequencies, {11: 69, 12: 16, 13: 10, 71: 1, 72: 1, 73: 1, 74: 1, 75: 1});
});

test('the recording has exactly one segment and 100 one-based stimulus positions', () => {
  assert.equal(rate, 1000);
  assert.equal(rate, truth.rateHz);
  assert.equal(markers[0], 'Brain Vision Data Exchange Marker File, Version 1.0');
  assert.equal(markers[3], '[Common Infos]');
  assert.equal(markers[4], 'Codepage=UTF-8');
  assert.equal(markers[7], '[Marker Infos]');
  assert.match(markers[9], /^Mk1=New Segment,,1,1,0,\d{20}$/);
  assert.equal(records.length, 100);
  assert.equal(records.length, truth.recordedStimulusCount);
  for (const [i, record] of records.entries()) {
    const line = markers[record.row - 1];
    assert.equal(line, 'Mk' + (i + 2) + '=Stimulus,S ' + record.code + ',' + (record.t + 1) + ',1,0');
    assert.ok(record.t > (i === 0 ? 0 : records[i - 1].t));
  }
});

test('independent clock oracle recovers the three anomalies and no ambiguous pairs', () => {
  const unused = new Set(records.map((_, i) => i));
  const counts = {ok: 0, late: 0, missing: 0, extra: 0, ambiguous: 0};
  const anomalies = [];
  const normal = [];
  for (const [i, event] of events.entries()) {
    const predicted = 180 + 1.00008 * event.t;
    const possible = records.map((_, j) => j).filter(j =>
      records[j].code === event.code && Math.abs(records[j].t - predicted) < 60);
    assert.ok(possible.length <= 1);
    if (!possible.length) {
      counts.missing++;
      assert.equal(i, 36);
      anomalies.push({status: 'missing', a: i, aRow: event.row, trial: i + 1,
        code: event.code, onsetMs: event.t, b: null, bRow: null});
      continue;
    }
    const j = possible[0];
    assert.ok(unused.delete(j));
    const record = records[j];
    const error = record.t - predicted;
    if (Math.abs(error) > 10) {
      counts.late++;
      assert.equal(i, 67);
      assert.equal(j, 67);
      assert.ok(Math.abs(error - 44) <= 1);
      anomalies.push({status: 'late', a: i, aRow: event.row, trial: i + 1, code: event.code,
        onsetMs: event.t, b: j, bRow: record.row, sample1: record.t + 1,
        observedMs: record.t, injectedDelayMs: 44});
    } else {
      counts.ok++;
      assert.ok(Math.abs(error) <= 1);
      normal.push([event.t, record.t - event.t]);
    }
  }
  for (const j of unused) {
    counts.extra++;
    assert.equal(j, 53);
    const record = records[j];
    assert.equal(record.code, '99');
    anomalies.push({status: 'extra', a: null, aRow: null, code: '99', b: j,
      bRow: record.row, sample1: record.t + 1, observedMs: record.t});
  }
  assert.deepEqual(counts, {ok: 98, late: 1, missing: 1, extra: 1, ambiguous: 0});
  assert.deepEqual(counts, truth.expected);
  assert.deepEqual(anomalies.sort((x, y) => x.status.localeCompare(y.status)),
    truth.anomalies.slice().sort((x, y) => x.status.localeCompare(y.status)));

  // Verify the realized drift independently of any matching implementation.
  const mean = f => normal.reduce((acc, pair) => acc + f(...pair), 0) / normal.length;
  const x0 = mean(x => x);
  const y0 = mean((x, y) => y);
  const slope = mean((x, y) => (x - x0) * (y - y0)) / mean(x => (x - x0) ** 2);
  const intercept = y0 - slope * x0;
  assert.ok(Math.abs(slope * 1e6 - truth.driftPpm) < 4);
  assert.ok(Math.abs(intercept - truth.offsetMs) < 0.3);
  assert.equal(truth.toleranceMs, 10);
  assert.equal(truth.referenceSec, 0);
});
