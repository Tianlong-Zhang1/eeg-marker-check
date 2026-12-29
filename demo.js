/* Entirely synthetic, deterministic oddball event logs. No EEG waveform or participant data. */
(function (host) {
  'use strict';

  function sequence(seed) {
    let state = seed >>> 0;
    return (n) => {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      return (state >>> 0) % n;
    };
  }

  const interval = sequence(403079);
  const shuffle = sequence(987815);
  const noise = sequence(791243);
  const rate = 1000;
  const baseMs = 180;
  const driftPpm = 80;
  const missingTrial = 37;
  const extraAfterTrial = 54;
  const delayedTrial = 68;
  const delayMs = 44;
  const anchors = new Map([[1, 71], [26, 72], [51, 73], [76, 74], [100, 75]]);
  const codes = [...Array(69).fill(11), ...Array(16).fill(12), ...Array(10).fill(13)];
  for (let i = codes.length - 1; i > 0; i--) {
    const j = shuffle(i + 1);
    [codes[i], codes[j]] = [codes[j], codes[i]];
  }

  const log = ['onset\tvalue'];
  const markers = [
    'Brain Vision Data Exchange Marker File, Version 1.0',
    '; Synthetic oddball markers only. No EEG waveform is supplied.',
    '',
    '[Common Infos]',
    'Codepage=UTF-8',
    'DataFile=synthetic-oddball.eeg',
    '',
    '[Marker Infos]',
    '; Positions are one-based. Sampling frequency is 1000 Hz.',
    'Mk1=New Segment,,1,1,0,20000101000000000000',
  ];
  const truth = {
    synthetic: true, rateHz: rate, toleranceMs: 10, referenceSec: 0,
    offsetMs: baseMs, driftPpm, jitterBoundMs: 0.5, sampleStepMs: 1,
    stimulusCount: 100, recordedStimulusCount: 100,
    expected: {ok: 98, late: 1, missing: 1, extra: 1, ambiguous: 0},
    // Both file rows and trial numbers are one-based. Input array indices are zero-based.
    anomalies: [],
  };

  let onsetMs = 1000;
  let recorded = 0;
  function record(code, timeMs, lateMs = 0) {
    const jitterUs = noise(1001) - 500;
    const position = 1 + Math.round(timeMs + baseMs + timeMs * driftPpm / 1e6 + lateMs + jitterUs / 1000);
    const b = recorded++;
    markers.push('Mk' + (b + 2) + '=Stimulus,S' + String(code).padStart(3, ' ') + ',' + position + ',1,0');
    return {b, bRow: markers.length, sample1: position, observedMs: position - 1};
  }

  for (let trial = 1; trial <= 100; trial++) {
    const code = anchors.get(trial) || codes.pop();
    log.push((onsetMs / 1000).toFixed(3) + '\t' + code);
    const source = {a: trial - 1, aRow: log.length, trial, code: String(code), onsetMs};
    if (trial === missingTrial) {
      truth.anomalies.push({status: 'missing', ...source, b: null, bRow: null});
    } else {
      const marker = record(code, onsetMs, trial === delayedTrial ? delayMs : 0);
      if (trial === delayedTrial) {
        truth.anomalies.push({status: 'late', ...source, ...marker, injectedDelayMs: delayMs});
      }
    }
    const gapMs = 800 + interval(601);
    if (trial === extraAfterTrial) {
      const marker = record(99, onsetMs + Math.floor(gapMs / 2));
      truth.anomalies.push({status: 'extra', a: null, aRow: null, code: '99', ...marker});
    }
    onsetMs += gapMs;
  }

  const a = {filename: 'synthetic-oddball.tsv', text: log.join('\n') + '\n'};
  const b = {filename: 'synthetic-oddball.vmrk', text: markers.join('\r\n') + '\r\n'};
  host.MarkerDemo = {a, b, rate, truth};
})(globalThis);
