/* MarkerCheck event reader. No file access, external requests or dependencies. */
(() => {
  'use strict';
  const limits = { chars: 8 * 1024 * 1024, rows: 100000, columns: 512, cells: 1000000 };
  const descriptions = {
    EMPTY: 'No data records.',
    LIMIT: 'File exceeds the reader limits.',
    ENCODING: 'Use a UTF-8 text file without invalid characters.',
    CSV_SYNTAX: 'Check quotation marks and field delimiters.',
    CSV_COLUMNS: 'A record has a different number of fields from the header.',
    HEADER: 'Provide at least two distinct, nonempty text column names.',
    VMRK: 'Check the marker section, marker numbers and fields.',
    SEGMENTS: 'Split discontinuous recordings into single segments first.',
    COLUMNS: 'Select distinct valid columns and a valid type filter.',
    UNIT: 'Check the time unit. BrainVision requires its original one-based positions.',
    RATE: 'Enter a positive sampling frequency in Hz.',
    TIME: 'Check the timestamp or sample number.',
    ORDER: 'Time decreases within the selected events. Check the run and clock.',
    CODE: 'Event code is missing or invalid.',
    NO_EVENTS: 'No events remain after filtering.'
  };
  function fail(code, row) {
    const error = new Error(descriptions[code]);
    error.code = code;
    if (row !== undefined) error.row = row;
    throw error;
  }
  const forbidden = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/;
  const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
  const isSegment = s => /^new\s+segment$/i.test(s.trim());
  function numeric(value, error, row) {
    const s = String(value).trim();
    if (!decimal.test(s)) fail(error, row);
    const n = Number(s);
    // Reject e.g. 1e-500 instead of reporting it as zero.
    if (!Number.isFinite(n) || (n === 0 && /[1-9]/.test(s.split(/[eE]/)[0]))) fail(error, row);
    return n;
  }
  function labels(rows, type, vmrk) {
    const values = new Set();
    if (type >= 0) for (const r of rows) {
      const v = r.cells[type].trim();
      if (!v || (vmrk && isSegment(v))) continue;
      if (v.length > 256 || forbidden.test(v)) fail('COLUMNS', r.row);
      values.add(v);
      if (values.size > 1024) fail('LIMIT', r.row);
    }
    return [...values];
  }

  // Use the same hints for the initial suggestion and for a later manual selection.
  const headingKey = s => s.toLowerCase().replace(/[\s_./()（）\[\]-]/g, '');
  const timeHints = new Map();
  for (const base of ['onset','time','timestamp','latency','start','stimtime','eventtime','markertime','时间','时间戳','起始时间','刺激时间']) {
    timeHints.set(base, {unit:'s', uncertain:base !== 'onset', explicit:false});
    for (const suffix of ['s','seconds','sec','second','秒']) timeHints.set(base + suffix, {unit:'s', explicit:true});
    for (const suffix of ['ms','msec','milliseconds','millisecond','毫秒']) timeHints.set(base + suffix, {unit:'ms', explicit:true});
  }
  for (const base of ['sample','samples','sampleindex','samplepoint','position','采样点','采样序号']) {
    timeHints.set(base, {unit:'sample0', uncertain:true, explicit:false});
    for (const suffix of ['0','1']) timeHints.set(base + suffix, {unit:'sample'+suffix, explicit:true});
  }

  // Record the first physical line, even when a quoted field spans several lines.
  function delimited(text, format) {
    const sep = format === 'tsv' ? '\t' : ',';
    const rows = [];
    let headers, i = 0, line = 1, cellCount = 0;
    function newline() {
      if (text[i++] === '\r' && text[i] === '\n') i++;
      line++;
    }
    while (i < text.length) {
      if (text[i] === '\r' || text[i] === '\n') { newline(); continue; }
      const row = line, cells = [];
      for (;;) {
        if (cells.length >= limits.columns || ++cellCount > limits.cells) fail('LIMIT', row);
        let value;
        if (text[i] === '"') {
          const start = ++i;
          while (i < text.length) {
            if (text[i] === '"') {
              if (text[i + 1] !== '"') break;
              i += 2;
            } else if (text[i] === '\r' || text[i] === '\n') newline();
            else i++;
          }
          if (i === text.length) fail('CSV_SYNTAX', row);
          value = text.slice(start, i).replace(/""/g, '"');
          i++;
          if (i < text.length && ![sep, '\r', '\n'].includes(text[i])) fail('CSV_SYNTAX', line);
        } else {
          const start = i;
          while (i < text.length && text[i] !== sep && text[i] !== '\r' && text[i] !== '\n') {
            if (text[i] === '"') fail('CSV_SYNTAX', line);
            i++;
          }
          value = text.slice(start, i);
        }
        cells.push(value);
        if (text[i] !== sep) break;
        i++;
      }
      if (i < text.length) newline();
      if (!headers) {
        headers = cells.map(h => h.trim());
        if (headers.length < 2 ||
            headers.some(h => !h || forbidden.test(h) || h.length > 256 || decimal.test(h)) ||
            new Set(headers.map(h => h.toLowerCase())).size !== headers.length) fail('HEADER', row);
      } else {
        if (cells.length !== headers.length) fail('CSV_COLUMNS', row);
        if (rows.length >= limits.rows) fail('LIMIT', row);
        rows.push({row, cells});
      }
    }
    if (!rows.length) fail('EMPTY');
    const warnings = [];
    const fields = headers.map(headingKey);
    const candidates = [];
    for (const [key, hint] of timeHints) {
      for (let col=fields.indexOf(key); col>=0; col=fields.indexOf(key,col+1)) candidates.push({col, ...hint});
    }
    const find = keys => keys.map(k => fields.indexOf(k)).filter(k => k >= 0);
    const codeCols = find(['code','eventcode','triggercode','stimcode','markercode','value','trigger','marker','description',
      'eventid','event','label','事件码','刺激码','标记码','触发码','编码','标记','事件','trialtype','type']);
    const typeCols = find(['type','eventtype','markertype','trialtype','类型','事件类型','标记类型']);
    // Never silently compare the second column of a two-column onset/duration file.
    const time = candidates[0]?.col ?? -1;
    const code = codeCols[0] ?? -1;
    const type = typeCols.find(c => c !== code && c !== time) ?? -1;
    const unit = candidates[0]?.unit ?? 's';
    if (candidates.length !== 1 || !codeCols.length ||
        codeCols.filter(n => n !== type).length > 1) warnings.push('CHECK_COLUMNS');
    if (!candidates.length || candidates[0].uncertain) warnings.push('CHECK_UNIT');
    return {format, headers, rows, defaults: {time, code, type, unit, filter: ''},
      types: labels(rows, type, false), warnings};
  }

  function vmrkFile(text) {
    const rows = [], seen = new Set();
    let inMarkers = false, found = false, segment = false, progressed = false, line = 0;
    // Scan, rather than split the full input into a potentially huge array of blank lines.
    const eol = /\r\n?|\n/g;
    for (let pos = 0; pos < text.length; ) {
      const match = eol.exec(text);
      const s = text.slice(pos, match ? match.index : text.length).trim();
      pos = match ? eol.lastIndex : text.length;
      line++;
      if (!s || s.startsWith(';')) continue;
      if (/^\[[^\]]+\]$/.test(s)) {
        inMarkers = /^\[\s*marker\s+infos\s*\]$/i.test(s);
        if (inMarkers && found) fail('VMRK', line);
        if (inMarkers) found = true;
        continue;
      }
      if (!inMarkers) {
        if (/^mk\d+\s*=/i.test(s)) fail('VMRK', line);
        continue;
      }
      const marker = /^mk(\d+)\s*=(.*)$/i.exec(s);
      if (!marker) fail('VMRK', line);
      const id = Number(marker[1]);
      if (!Number.isSafeInteger(id) || id <= 0 || seen.has(id)) fail('VMRK', line);
      seen.add(id);
      if (rows.length >= limits.rows) fail('LIMIT', line);
      const parts = marker[2].split(',', 7);
      if (parts.length < 5 || parts.length > 6 ||
          (parts[5]?.trim() && !/^\d{20}$/.test(parts[5].trim()))) fail('VMRK', line);
      // Dates and links to recordings are unnecessary for this relative-time comparison.
      const cells = parts.slice(0, 5).map((v, j) => j < 2 ? v.replace(/\\1|\x01/g, ',') : v.trim());
      const kind = cells[0].trim();
      if (!kind || forbidden.test(kind)) fail('VMRK', line);
      const uint = v => /^\d+$/.test(v) && Number.isSafeInteger(Number(v));
      if (!uint(cells[2]) || Number(cells[2]) < 1) fail('TIME', line);
      if ((cells[3] && !uint(cells[3])) ||
          (cells[4] && cells[4] !== '-1' && !uint(cells[4]))) fail('VMRK', line);
      if (isSegment(kind)) {
        if (segment || progressed || Number(cells[2]) !== 1) fail('SEGMENTS', line);
        segment = true;
      }
      // A return to sample 1 after any later marker can indicate a new run,
      // even when that earlier marker will be removed by the type filter.
      if (Number(cells[2]) > 1) progressed = true;
      rows.push({row: line, cells});
    }
    if (!found) fail('VMRK');
    if (!rows.length) fail('EMPTY');
    const types = labels(rows, 0, true);
    const filter = types.includes('Stimulus') ? 'Stimulus' : '';
    return {format: 'vmrk', headers: ['Type','Description','Position','Size','Channel'], rows,
      defaults: {time: 2, code: 1, type: 0, unit: 'sample1', filter}, types, warnings: []};
  }

  function parse(input, filename = '') {
    if (typeof input !== 'string') fail('ENCODING');
    if (input.length > limits.chars) fail('LIMIT');
    if (/[\x00\ufffd]/.test(input)) fail('ENCODING');
    const text = input.replace(/^\ufeff/, '');
    if (!text.trim()) fail('EMPTY');
    if (/\.vmrk$/i.test(filename) || (!/\.(?:csv|tsv)$/i.test(filename) &&
        (/^\s*Brain\s*Vision Data Exchange Marker File/i.test(text) ||
         /^[ \t]*\[[ \t]*marker[ \t]+infos[ \t]*\][ \t]*\r?$/im.test(text)))) return vmrkFile(text);
    const tsv = /\.tsv$/i.test(filename) ||
      (!/\.csv$/i.test(filename) && /^[^\r\n]*\t/.test(text));
    return delimited(text, tsv ? 'tsv' : 'csv');
  }

  function extract(parsed, options = {}) {
    const {rows, headers, defaults, format} = parsed;
    const {time, code, type, unit, filter, rate, normalize} = {...defaults, ...options};
    const vmrk = format === 'vmrk';
    const sample = unit === 'sample0' || unit === 'sample1';
    const valid = i => Number.isInteger(i) && i >= 0 && i < headers.length;
    if (!valid(time) || !valid(code) || time === code ||
      (type !== -1 && (!valid(type) || type === time || type === code)) ||
      typeof filter !== 'string' || (filter && type === -1)) fail('COLUMNS');
    if ((!sample && unit !== 'ms' && unit !== 's') ||
        (vmrk && (time !== 2 || code !== 1 || type !== 0 || unit !== 'sample1'))) fail('UNIT');
    const hz = sample ? numeric(rate, 'RATE') : 1;
    if (hz <= 0) fail('RATE');
    const events = [], warnings = new Set(parsed.warnings), source = new Map(), kinds = new Set();
    if (!vmrk) {
      const hint = timeHints.get(headingKey(headers[time]));
      if (hint?.explicit ? hint.unit !== unit : (hint?.unit === 'sample0' && !sample)) warnings.add('UNIT_CONFLICT');
      if (hint?.uncertain) warnings.add('CHECK_UNIT');
      if (type === -1 && defaults.type >= 0 && defaults.type !== code && defaults.type !== time && parsed.types.length) {
        warnings.add('TYPES_NOT_FILTERED');
      }
    }
    let skipped = 0;
    for (const {row, cells} of rows) {
      const kind = type === -1 ? '' : cells[type].trim();
      if ((vmrk && isSegment(kind)) || (filter && kind !== filter)) { skipped++; continue; }
      kinds.add(kind);
      const s = cells[time].trim();
      const n = numeric(s, 'TIME', row);
      const origin = unit === 'sample1' ? 1 : 0;
      if (sample && (!/^\+?\d+(?:\.0+)?$/.test(s) || !Number.isSafeInteger(n) || n < origin)) fail('TIME', row);
      const t = sample ? (n - origin) / hz : unit === 'ms' ? n / 1000 : n;
      // Millisecond differences should not be lost to a huge time origin.
      if (!Number.isFinite(t) || (t === 0 && n !== origin) || Math.abs(t) * 1e6 > Number.MAX_SAFE_INTEGER) fail('TIME', row);
      const previous = events[events.length - 1];
      if (previous && t < previous.t) fail('ORDER', row);
      if (previous && t === previous.t) warnings.add('SIMULTANEOUS');
      const rawCode = cells[code], trimmed = rawCode.trim();
      if (!trimmed || trimmed.length > 256 || forbidden.test(trimmed) || /^(?:n\/a|nan|null)$/i.test(trimmed)) fail('CODE', row);
      const value = normalize === true && (!vmrk || kind === 'Stimulus')
        ? trimmed.replace(/^S *([0-9]+)$/, '$1') : trimmed;
      if (source.has(value) && source.get(value) !== rawCode) warnings.add('CODE_MERGE');
      else source.set(value, rawCode);
      events.push({code: value, t, row, rawCode});
    }
    if (!events.length) fail('NO_EVENTS');
    if (kinds.size > 1) warnings.add('MIXED_TYPES');
    else if (type >= 0 && !filter && !kinds.has('')) warnings.add('TYPES_NOT_FILTERED');
    return {events, skipped, warnings: [...warnings]};
  }
  globalThis.MarkerRead = Object.freeze({parse, extract});
})();
