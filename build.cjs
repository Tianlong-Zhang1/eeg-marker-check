// Reproduce the permanent, self-contained app with Node.js. No npm install needed.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname,name),'utf8');
const output = process.argv[2] || path.join(__dirname,'index.html');
const scripts = ['read.js','core.js','demo.js','chart.js','app.js'].map(name => read(name)).join('\n;\n');
if (/<\/script\b/i.test(scripts)) throw Error('Inline script contains a closing tag');
const page = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'">
<title>Marker Check · 脑电事件核对</title>
<meta name="description" content="Compare experiment event logs against EEG markers locally. Check timing residuals and unmatched triggers with source-line references. CSV, TSV and BrainVision VMRK.">
<style>${read('style.css')}</style>
</head>
<body>
<noscript>请启用 JavaScript 以在本机核对事件。Enable JavaScript for local event checks.</noscript>
<div id="app"></div>
<script>
${scripts}
</script>
</body>
</html>\n`;
fs.mkdirSync(path.dirname(output), {recursive:true});
fs.writeFileSync(output, page);
console.log(path.basename(output),Buffer.byteLength(page),'bytes');
