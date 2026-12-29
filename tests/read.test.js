/* node --test tests/read.test.js */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
require('../read.js');
const {parse, extract} = globalThis.MarkerRead;
const table = (value, name = 'input.csv') => parse(value, name);
const markers = (...rows) => parse(['Brain Vision Data Exchange Marker File, Version 1.0',
  '[Common Infos]','Codepage=UTF-8','DataFile=unused.eeg','[Marker Infos]',
  '; Check that line numbers include this comment.', ...rows].join('\r\n'), 'input.VMRK');
function rejects(code, run, row) {
  assert.throws(run, e => e instanceof Error && e.code === code && (row === undefined || e.row === row),
    'Expected ' + code + (row ? ' on line ' + row : ''));
}

test('CSV preserves RFC quotation, separators, raw values and physical line numbers', () => {
  const data = table('\ufeff"onset","code",note\r\n-0.125,"A,B","first\r\nsecond"\r\n\r\n0,"001","an ""example"""\r\n1," X ",');
  assert.deepEqual(data.headers, ['onset','code','note']);
  assert.deepEqual(data.rows, [
    {row:2,cells:['-0.125','A,B','first\r\nsecond']},
    {row:5,cells:['0','001','an "example"']},
    {row:6,cells:['1',' X ','']}
  ]);
  assert.deepEqual(extract(data).events, [
    {t:-.125, code:'A,B', rawCode:'A,B', row:2},
    {t:0, code:'001', rawCode:'001', row:5},
    {t:1, code:'X', rawCode:' X ', row:6}
  ]);
});

test('UTF-8 tables tolerate CR, LF, CRLF, a final record without a newline and quoted tabs', () => {
  for (const nl of ['\r','\n','\r\n']) {
    const input = ['时间（毫秒）\t触发码\tnote','-1e2\t声音\t"内\t部"','0\t图形\t'].join(nl);
    const data = parse(input);
    assert.equal(data.format, 'tsv');
    assert.equal(data.defaults.unit, 'ms');
    assert.equal(data.rows[0].cells[2], '内\t部');
    assert.deepEqual(extract(data).events.map(e => e.t), [-0.1,0]);
  }
});

test('BIDS event times allow negative seconds and choose value ahead of trial_type', () => {
  const data = table('onset\tduration\ttrial_type\tvalue\n-0.2\t0\tinit\t01\n.25\t0\ttrial\t12\n.5\t0\ttrial\t11', 'test_events.tsv');
  assert.deepEqual(data.defaults, {time:0,code:3,type:2,unit:'s',filter:''});
  assert.deepEqual(data.types, ['init','trial']);
  assert.deepEqual(extract(data).events.map(e => e.code), ['01','12','11']);
  assert.ok(extract(data).warnings.includes('MIXED_TYPES'));
  const filtered = extract(data, {filter:'trial'});
  assert.equal(filtered.skipped, 1);
  assert.deepEqual(filtered.events.map(e => e.row), [3,4]);
  assert.deepEqual(filtered.warnings, []);
  assert.equal(extract(data, {type:-1,code:2}).events[0].code, 'init');
});

test('sample reference and arbitrary explicit mappings are honored', () => {
  const data = table('a,b,kind\n001,1,match\n002,3,match');
  assert.equal(data.defaults.time, -1);
  assert.equal(data.defaults.code, -1);
  rejects('COLUMNS', () => extract(data));
  const noMarker = table('onset,duration\n1,0\n2,0');
  assert.equal(noMarker.defaults.code, -1);
  rejects('COLUMNS', () => extract(noMarker));
  assert.ok(data.warnings.includes('CHECK_COLUMNS'));
  assert.ok(data.warnings.includes('CHECK_UNIT'));
  const base = {time:1,code:0,type:2,filter:'match',rate:'500'};
  assert.deepEqual(extract(data, {...base,unit:'sample0'}).events.map(e => e.t), [.002,.006]);
  assert.deepEqual(extract(data, {...base,unit:'sample1'}).events.map(e => e.t), [0,.004]);
  assert.deepEqual(extract(data, {...base,unit:'ms'}).events.map(e => e.t), [.001,.003]);
  assert.deepEqual(extract(data, {...base,unit:'s'}).events.map(e => e.t), [1,3]);
});

test('input descriptions never execute, normalization is explicit, narrow and reversible', () => {
  const values = ['S  001','S001','S1','s 1','R  1','1','S 1.2','S -1','001','<script>','@cmd','+11','__proto__'];
  const data = table('onset,code\n'+values.map((v,i) => i + ',' + v).join('\n'));
  const before = JSON.stringify(data);
  assert.deepEqual(extract(data).events.map(e => e.code), values);
  const out = extract(data, {normalize:true});
  assert.deepEqual(out.events.map(e => e.code), ['001','001','1','s 1','R  1','1','S 1.2','S -1','001','<script>','@cmd','+11','__proto__']);
  assert.deepEqual(out.events.map(e => e.rawCode), values);
  assert.ok(out.warnings.includes('CODE_MERGE'));
  assert.equal(JSON.stringify(data), before);
});

test('BrainVision uses sample 1 at time zero, ignores dates, skips segment metadata and filters by marker type', () => {
  const data = markers('Mk1=New Segment,,1,1,0,20000101000000000000',
    'Mk2=Stimulus,S  7,1,1,0','Mk3=Response,R  7,3,1,-1','Mk4=Stimulus,S 20,1000,0,0','[Comment]','free text');
  assert.deepEqual(data.defaults, {time:2,code:1,type:0,unit:'sample1',filter:'Stimulus'});
  assert.deepEqual(data.types, ['Stimulus','Response']);
  assert.equal(JSON.stringify(data).includes('20000101000000000000'), false);
  assert.equal(JSON.stringify(data).includes('unused.eeg'), false);
  const out = extract(data, {rate:250,normalize:true});
  assert.deepEqual(out.events, [
    {code:'7',rawCode:'S  7',row:8,t:0},{code:'20',rawCode:'S 20',row:10,t:3.996}
  ]);
  assert.equal(out.skipped, 2);
  const all = extract(data,{rate:250,filter:'',normalize:true});
  assert.equal(all.skipped, 1);
  assert.deepEqual(all.events.map(e => e.code), ['7','R  7','20']);
  assert.ok(all.warnings.includes('MIXED_TYPES'));
  assert.equal(extract(data,{rate:250,filter:'Response'}).events[0].row, 9);
  rejects('NO_EVENTS', () => extract(data, {rate:250,filter:'New Segment'}));
  rejects('UNIT', () => extract(data, {rate:250,unit:'sample0'}));
  rejects('UNIT', () => extract(data, {rate:250,code:3}));
});

test('BrainVision decodes the two comma placeholders and retains non-stimulus descriptions', () => {
  const data = markers('Mk1=Note\\1A,Hi\\1there,1,0,0','Mk2=Note\x01A,S 1,3,1,0');
  assert.deepEqual(data.types, ['Note,A']);
  assert.deepEqual(extract(data, {rate:1,normalize:true}).events.map(e => e.code), ['Hi,there','S 1']);
});

test('BrainVision rejects gaps in continuity instead of concatenating discontinuous segments', () => {
  rejects('SEGMENTS', () => markers('Mk1=New Segment,,1,1,0','Mk2=Stimulus,S 17,2,1,0','Mk3=New Segment,,100,1,0'),9);
  rejects('SEGMENTS', () => markers('Mk1=new segment,,5,1,0'),7);
  rejects('SEGMENTS', () => markers('Mk1=New Segment,,1,1,0','Mk2=New Segment,,1,1,0'),8);
});

test('a late reset to sample 1 is rejected even after a filtered-out marker', () => {
  for (const first of ['Stimulus','Response','Comment']) {
    rejects('SEGMENTS', () => markers('Mk1='+first+',A,100,1,0','Mk2=New Segment,,1,1,0',
      'Mk3=Stimulus,B,201,1,0'),8);
  }
});

test('a single segment at the first sample can tie with another marker', () => {
  const m = markers('Mk1=Stimulus,A,1,1,0','Mk2=new  segment,,1,1,0','Mk3=Stimulus,B,3,1,0');
  const out = extract(m,{rate:1000});
  assert.deepEqual(out.events.map(e => [e.t,e.row]), [[0,7],[.002,9]]);
  assert.equal(out.skipped,1);
});

test('explicit time units and origins are checked against the selected column, without overriding it', () => {
  for (const [name,expected,unit,t] of [['onset_s','s','ms',.004],['时间（毫秒）','ms','s',4],
    ['Sample_1','sample1','sample0',.008],['采样点0','sample0','sample1',.006],
    ['time (msec)','ms','sample1',.006],['Position','sample0','ms',.004]]) {
    const data = table('onset,code,'+name+'\n1,X,4');
    const read = u => extract(data,{time:2,unit:u,rate:500});
    assert.ok(read(unit).warnings.includes('UNIT_CONFLICT'),name);
    assert.equal(read(unit).events[0].t,t);
    assert.ok(!read(expected).warnings.includes('UNIT_CONFLICT'),name);
  }
  assert.ok(!extract(table('sample,code\n1,A'),{rate:1,unit:'sample1'}).warnings.includes('UNIT_CONFLICT'));
  assert.ok(!extract(table('time,value\n1,A'),{unit:'ms'}).warnings.includes('UNIT_CONFLICT'));
});

test('time columns with equivalent spellings still require review', () => {
  const p = table('time_s,time (s),code\n1,2,A');
  assert.ok(p.warnings.includes('CHECK_COLUMNS'));
  assert.equal(extract(p,{time:1}).events[0].t,2);
});

test('ignoring a type column keeps a warning, including single-label inputs', () => {
  const a = table('onset,value,type\n0,A,stim\n1,A,button');
  const b = table('onset,value,type\n0,A,stim\n1,B,stim');
  for (const p of [a,b]) {
    assert.ok(extract(p,{type:-1}).warnings.includes('TYPES_NOT_FILTERED'));
    assert.ok(!extract(p,{filter:'stim'}).warnings.includes('TYPES_NOT_FILTERED'));
    assert.ok(!extract(p,{type:-1,code:2}).warnings.includes('TYPES_NOT_FILTERED'));
  }
  assert.ok(extract(b).warnings.includes('TYPES_NOT_FILTERED'));
  assert.ok(extract(a).warnings.includes('MIXED_TYPES'));
});

test('BrainVision rejects malformed records and does not silently discard a second section', () => {
  for (const s of ['Mk0=Type,A,1,1,0','Mk1=Type,A,1','Mk1=Type,A,1,x,0','Mk1=Type,A,1,1,-2',
    'Mk1=Type,A,1,1,0,,','Mk1=Type,A,1,3,1,0','Mk1=,A,1,1,0','broken','[Marker Infos]']) {
    rejects('VMRK', () => markers(s), 7);
  }
  rejects('VMRK', () => markers('Mk1=Type,A,1,1,0','Mk1=Type,B,2,1,0'), 8);
  rejects('VMRK', () => parse('Mk1=Stimulus,S1,1,1,0','e.vmrk'), 1);
  rejects('VMRK', () => parse('Brain Vision Data Exchange Marker File, Version 1.0','e.vmrk'));
  for (const n of ['','-1','0','1.2','2e3','9007199254740993']) rejects('TIME', () => markers('Mk1=Stimulus,S 1,'+n+',1,0'), 7);
});

test('blank fields, malformed CSV syntax and ragged records fail with a physical line', () => {
  for (const text of ['', '\n\n','\ufeff','onset,code\n']) rejects('EMPTY', () => table(text));
  for (const text of ['onset,code\n\x001,x', '\ufffd,code\n1,x']) rejects('ENCODING', () => table(text));
  for (const head of ['onset','1,2','onset,','Code, code','a,b,a','  ,d']) {
    rejects('HEADER', () => table(head+'\n1,2'), 1);
  }
  for (const row of ['1,"oops','1,x"oops','1,"a"oops']) rejects('CSV_SYNTAX', () => table('onset,code\n'+row), 2);
  for (const row of ['1','1,2,3','1,x,']) rejects('CSV_COLUMNS', () => table('onset,code\n'+row), 2);
  rejects('CSV_COLUMNS', () => table('onset,code,note\n1,2,"x\ny"\n1,3'), 4);
  for (const code of ['','  ','n/a','NaN','NULL','A\u202eB','x'.repeat(257)]) {
    rejects('CODE', () => extract(table('onset,code\n1,' + code)), 2);
  }
});

test('invalid time, rate or mappings are not coerced to valid events', () => {
  for (const s of ['',' ','n/a','NaN','Infinity','0x10','9ms','1e309','1e-999','1.2.3','123456789123456']) {
    rejects('TIME', () => extract(table('onset,code\n'+s+',x')), 2);
  }
  for (const s of ['0','-1','0.1','10.0000000000000001','1e2']) {
    rejects('TIME', () => extract(table('sample1,code\n'+s+',x'), {rate:20}), 2);
  }
  const data = table('sample,code\n1,x');
  for (const rate of [undefined,null,0,-1,Infinity,NaN,' ','0x10','250 Hz','1e-999']) {
    rejects('RATE', () => extract(data, {rate}));
  }
  for (const args of [{code:0},{time:-1},{time:0.5},{type:2},{type:1},{filter:'Stimulus'}]) {
    rejects('COLUMNS', () => extract(data, args));
  }
  rejects('UNIT', () => extract(data, {unit:'ticks'}));
});

test('chronology checks the selected events, preserves ties and does not sort the input', () => {
  const data = table('onset,code,type\n1,A,a\n1,B,a\n0,C,b');
  rejects('ORDER', () => extract(data), 4);
  const tie = extract(data, {filter:'a'});
  assert.deepEqual(tie.events.map(e => e.row), [2,3]);
  assert.ok(tie.warnings.includes('SIMULTANEOUS'));
  assert.equal(tie.skipped, 1);
  rejects('NO_EVENTS', () => extract(data, {filter:'A'}));
});

test('guardrails reject oversized inputs', () => {
  rejects('LIMIT', () => table('x'.repeat(8*1024*1024 + 1)));
  rejects('LIMIT', () => table('a,'.repeat(512) + 'b\n1,2'), 1);
  rejects('LIMIT', () => table('onset,code\n' + '1,x\n'.repeat(100001)), 100002);
});

test('packaged synthetic logs have the documented event counts, codes and time origin', () => {
  function read(ext) {
    const filename = path.join(__dirname, '../examples/synthetic-oddball.' + ext);
    return extract(parse(fs.readFileSync(filename,'utf8'),filename), {rate:1000,normalize:true});
  }
  const a = read('tsv'), b = read('vmrk');
  assert.deepEqual([a.events.length,b.events.length,a.skipped,b.skipped], [100,100,0,1]);
  assert.deepEqual([a.events[0].row,b.events[0].row], [2,11]);
  assert.deepEqual([a.events[0].code,b.events[0].code], ['71','71']);
  assert.deepEqual([a.events[0].t,b.events[0].t], [1,1.18]);
  assert.deepEqual([a.warnings,b.warnings], [[],[]]);
});
