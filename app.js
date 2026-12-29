(function(){
'use strict';
const $=x=>document.getElementById(x);
const tx=(zh,en)=>english?en:zh;
const sides=['A','B'];
const app=$('app');
let english=(new URLSearchParams(location.search).get('lang')||location.hash.slice(1))==='en',result=null,view='setup',filter='issues',page=0,selected=-1;
let draft={A:null,B:null},errors={},pending={},serial=0;
let conf={tol:'10',mode:'auto',max:'30000',fixed:'0'};
const number=(v,d=2,signed=false)=>Number.isFinite(v)?(signed&&v>0?'+':'')+v.toFixed(d).replace(/^-0(\.0+)?$/,'0$1'):'—';
const esc=value=>String(value??'').replace(/[&<>"']/g,s=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[s]));
const statusText=s=>({
 ok:tx('容差内','In tolerance'),missing:tx('仅刺激端','A only'),extra:tx('仅采集端','B only'),late:tx('残差超限','Out of tolerance'),ambiguous:tx('配对不确定','Uncertain')
})[s];
const methodText=s=>({affine:tx('线性漂移拟合','Linear drift fit'),constant:tx('固定偏移拟合','Offset fit'),manual:tx('手动固定偏移','Fixed by user'),unresolved:tx('未建立时间映射','No reliable fit')})[s];
const confidenceText=s=>({high:tx('较强','Strong'),medium:tx('有限','Moderate'),low:tx('不足','Insufficient')})[s];
const unitText=s=>({s:tx('秒','Seconds'),ms:tx('毫秒','Milliseconds'),sample0:tx('采样点，0 起算','Samples, zero-based'),sample1:tx('采样点，1 起算','Samples, one-based')})[s];
const icon=name=>{
 const paths={
 lock:'M7 10V7a5 5 0 0 1 10 0v3M5 10h14v11H5zM12 14v3',
 upload:'M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5',
 print:'M7 8V3h10v5M7 17H3V8h18v9h-4m-10-4h10v8H7zM17 10.5h1',
 save:'M12 3v13m-5-5 5 5 5-5M4 16v5h16v-5',
 next:'m9 5 7 7-7 7',back:'m15 5-7 7 7 7',
 ok:'M21 12a9 9 0 1 1-4-7.5M8 11l4 4 9-10',
 flag:'M12 2 2 20h20L12 2ZM12 9v4m0 3v.5',
 time:'M21 12a9 9 0 1 1-9-9 9 9 0 0 1 9 9ZM12 7v5l3 2',
 trend:'M3 17 9 11l4 4 8-9m-6 0h6v6',
 tune:'M3 7h8m4 0h6M3 17h3m4 0h11M11 5h4v4h-4zM6 15h4v4H6z',
 x:'M6 6l12 12M18 6 6 18',info:'M21 12a9 9 0 1 1-9-9 9 9 0 0 1 9 9ZM12 11v5m0-9v.2',
 check:'m5 13 4 4L19 6'
 };
 return `<svg aria-hidden="true" class="icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]||''}"/></svg>`;
};
const mark='<svg viewBox="0 0 36 36" class="mark" aria-hidden="true"><rect width="36" height="36" fill="#086e64" rx="10"/><path d="M5 18h5l3-9 5 18 4-14 3 5h6" fill="none" stroke="#e5fff9" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"/><circle cx="30" cy="18" r="2.1" fill="#a0f4d9"/></svg>';
const btn=(id,text,ic='',cls='')=>`<button type="button" class="btn ${cls}" id="${id}">${ic?icon(ic):''}${text}</button>`;
const plain=(id,text)=>`<button type="button" class="plain" id="${id}">${text}</button>`;
const header=()=>`<header class="site-head"><div class="wrap spread"><div class="wordmark">${mark}Marker Check</div><div class="head-actions"><span class="secure">${icon('lock')}${tx('文件仅在本机处理','Processed locally')}</span>${plain('help',tx('方法与限制','Methods'))}${btn('lang',tx('EN','中文'))}</div></div></header>`;
const footer=()=>`<footer class="wrap spread"><span>Marker Check · v1.0.1 &nbsp; ${tx('用于科研数据核对，无需上传文件。','Local checks for research data. No upload required.')}</span><div class="inline">${plain('demo',tx('查看合成示例','Load demo'))}${plain('clear',tx('清空数据','Clear data'))}</div></footer>`;
const methodDialog=()=>`<dialog id="method" class="dialog" aria-labelledby="methodTitle">
<div class="spread"><h2 id="methodTitle">${tx('如何解读核对结果','How to read this report')}</h2><button class="btn mini" id="closeHelp" aria-label="${tx('关闭','Close')}">${icon('x')}</button></div>
<h3>${tx('需要同一段实验的两份事件日志','Use logs from one continuous run')}</h3>
<p>${tx('A 是刺激程序的事件，B 是采集系统的标记。选择同一类事件并核对时间单位、采样率和事件码。示例中的 10 ms 仅用于演示，实际容差应由实验协议决定。长时间中断、记录重启和多段数据需要分段核对。','A is the stimulus log and B is the recording log. Check event selection, units, sampling rate and code definitions. The demo uses 10 ms for illustration. Choose a tolerance appropriate to your protocol. Split at resets, breaks and restarts.')}</p>
<h3>${tx('同码、保序、一对一','One-to-one, same code, in order')}</h3>
<p>${tx('程序在给定的偏移范围内寻找一致的配对。自动模式估计 B 相对 A 的偏移，仅在证据足够时加入线性漂移。手动模式固定两端时间差。配对搜索窗比判定容差宽，所以仍能发现部分超限事件。窗口外的同码可能表现为两条单边记录。','The tool looks for consistent pairs in the selected offset range. Automatic mode estimates B relative to A and adds a linear drift term only when supported. Manual mode holds B minus A fixed. The association window is wider than the tolerance. An event outside that window may appear as two unmatched records.')}</p>
<h3>${tx('时间差、残差和漂移','Difference, residual and drift')}</h3>
<p>${tx('原差是 B 时间减 A 时间。残差等于原差减去该时刻的预期时间差，正值表示 B 相对拟合值偏晚。相对漂移 1 ppm 表示每 1,000 秒时间差变化 1 ms。拟合会吸收整体固定延迟。若两端共用已验证的时间基准，可手动将偏移设为 0 ms。','Raw difference is B minus A. Residual is the raw difference minus the modeled difference at that time. A positive residual means B is later than modeled. A drift of 1 ppm changes the difference by 1 ms in 1,000 seconds. Fitting absorbs constant delays. If a common time base is independently established, use a fixed offset of 0 ms to retain them.')}</p>
<h3>${tx('哪些情况要人工看','When manual review matters')}</h3>
<p>${tx('仅 A 或仅 B 表示没有找到可靠对应项，原因可能包括漏标、额外标记、错码、筛选或单位设置。短序列、周期重复码、密集事件与裁剪都容易错配。请用独立同步信号复核。证据等级描述全局配对的一致性，无法给出单个配对正确的概率。','A-only or B-only records may indicate missing or extra markers, different codes, filtering or unit errors. Check short, periodic, cropped and dense streams against independent synchronization markers. Fit evidence describes global agreement and gives no probability for an individual pair.')}</p>
<h3>${tx('检查范围','Scope')}</h3>
<p>${tx('日志无法单独确定刺激的物理起始时刻或硬件延迟。需要时用光电二极管或麦克风独立验证。本工具不读取 EEG 波形，不改写文件，不提供临床判断。导出的文件和打印件可能包含事件码或文件名，请先脱敏。','Logs alone cannot establish physical stimulus onset or hardware latency. Verify with a photodiode or microphone as appropriate. The tool reads no EEG waveforms, modifies no source files and offers no clinical interpretation. De-identify before sharing exports or printouts that may contain codes or filenames.')}</p>
${btn('dismiss',tx('知道了','Close'),'','primary')}</dialog>`;
function describeError(err){
 const messages={
 EMPTY:['文件为空或没有数据。','No records found.'],LIMIT:['文件超出读取限制，请分段或减少列数。自动识别的类型列最多 1,024 种标签。','File exceeds reader limits. Split the run or remove unused columns. A detected type column accepts up to 1,024 labels.'],ENCODING:['请将文件另存为 UTF-8 文本。','Save a copy as UTF-8 text.'],CSV_SYNTAX:['引号格式有误，请检查分隔符和转义。','Malformed quotes. Check delimiters and escaping.'],CSV_COLUMNS:['该行列数与表头不一致。','Column count differs from the header.'],HEADER:['需要至少两个不重复的非空文字表头。','Provide at least two distinct, nonempty text headers.'],VMRK:['请检查 BrainVision 文件结构和标记编号。','Check the BrainVision marker structure and numbering.'],SEGMENTS:['发现分段标记，请先按连续记录拆分并核准各段起点。','Segment boundary detected. Split the run and verify each origin.'],COLUMNS:['请指定不同的时间列与事件码列，检查类型选择。','Choose distinct time and code columns and check the type selection.'],UNIT:['请确认时间单位和列映射。','Confirm the time unit and column mapping.'],RATE:['请填写该次记录的正采样率（Hz）。','Enter a positive sampling rate in Hz for this recording.'],TIME:['时间值无效，请检查数值、单位和采样点起始编号。','Invalid time. Check numeric values, units and sample origin.'],ORDER:['时间发生倒退，请检查顺序或按记录段拆分。','Time decreases. Check order or split at recording breaks.'],CODE:['事件码缺失、过长或含无效字符。','Event code missing, too long or invalid.'],NO_EVENTS:['所选类型没有可用事件。','No events remain after filtering.'],REQUIRED:['请分别选择两份文件。','Choose both log files.'],FILE:['请使用 .csv、.tsv 或 .vmrk 文件。','Use .csv, .tsv or .vmrk files.'],READ:['无法读取文件，请重新选择本机文件。','Could not read file. Choose a local file again.'],SETTINGS:['请检查容差和偏移参数的范围。','Check the tolerance and offset ranges.'],COUNT:['每侧最多核对 20,000 条筛选后事件，请分段。','Split the run into at most 20,000 selected events per side.'],BAD:['无法核对。请检查时间范围、单位和输入格式。','Unable to compare. Check time range, units and input format.']
 };
 const msg=messages[err.code]||messages.BAD;
 return (err.side?esc(err.side)+' · ':'')+(err.row?tx('第 '+err.row+' 行 · ','Line '+err.row+' · '):'')+tx(...msg);
}
function warnText(code){
 const w={
 UNIT_CONFLICT:['所选单位或采样起点与列名不一致。结果按手动选择计算，请确认。','The unit or sample origin differs from the column heading. Check your selection before using these results.'],
 TYPES_NOT_FILTERED:['未按事件类型筛选。请确认两侧相同事件码的含义一致。','No type filter applied. Verify that matching codes mean the same thing on both sides.'],
 CHECK_COLUMNS:['核实列映射。','Verify column selection.'],CHECK_UNIT:['请核实时间单位及采样点编号起始值。','Verify units and sample origin.'],SIMULTANEOUS:['检测到相同时刻的多条事件，已保留文件顺序。','Simultaneous events kept in file order.'],MIXED_TYPES:['混合事件类型，仅按事件码核对。','Mixed event types. Only codes are compared.'],CODE_MERGE:['不同原码已规范为同一码，请确认含义一致。','Distinct raw codes were normalized to one value. Check their meaning.'],no_pairs:['搜索范围内未找到可靠的同码配对。请核对事件码、单位与偏移范围。','No reliable same-code pairs in range. Check codes, units and offset.'],few_pairs:['可用配对较少，建议补充同步锚点。','Few pairs. Add independent synchronization markers.'],low_overlap:['两端重叠比例低，检查筛选和时间范围。','Low overlap. Check filters and time spans.'],competing_offsets:['多个整体对齐方案均合理，需独立的同步信息。','Multiple alignments fit. Supply independent timing evidence.'],local_ambiguity:['局部存在相似候选配对，已标记待人工核实。','Competing local pairs require review.'],dense_events:['候选过密，请缩小偏移范围或按类型分组核对。','Too many candidates. Narrow the range or filter by type.'],unstable_timing:['时间关系不稳定，请检查时钟重置、单位或断点。','Unstable timing. Check resets, units and interruptions.'],offset_limit:['估算偏移接近搜索边界，请核实范围。','Estimate near the search boundary. Check the range.'],drift_unavailable:['证据不足以估计线性漂移，仅拟合固定偏移。','Insufficient evidence for linear drift. Used an offset only.']
 };
 return w[code]?tx(...w[code]):tx('请手动核实配对','Review manually')+' · '+esc(code);
}
function options(entries,current){
 return entries.map(([v,label])=>`<option value="${esc(v)}"${String(v)===String(current)?' selected':''}>${esc(label)}</option>`).join('');
}
function field(label,id,control){return `<label class="field" for="${id}">${label}${control}</label>`;}
function menu(label,id,entries,current,disabled=false){return field(label,id,`<select id="${id}"${disabled?' disabled':''}>${options(entries,current)}</select>`);}
function numeric(label,id,value,lo,hi,ph=''){return field(label,id,`<input id="${id}" inputmode="decimal" type="number" min="${lo}" max="${hi}" step="any" placeholder="${esc(ph)}" value="${esc(value)}">`);}
function fileCard(side){
 const d=draft[side],title=side==='A'?tx('刺激程序日志','Stimulus log'):tx('采集端标记','Recording markers');
 const selector=`<label class="drop${d?' loaded':''}" id="drop${side}">${icon('upload')}<strong>${d?esc(d.name):pending[side]?tx('读取中…','Reading…'):tx('选择文件或拖到这里','Select a file or drop it here')}</strong><span class="small">${d?d.parsed.format.toUpperCase()+' · '+d.parsed.rows.length+tx(' 条记录 · 点击替换',' records · Click to replace'):tx('支持 CSV、TSV 和 BrainVision VMRK','CSV, TSV or BrainVision VMRK')}</span><input type="file" accept=".csv,.tsv,.vmrk" id="file${side}" aria-label="${title}"></label>`;
 let controls='';
 if(d){
  const p=d.parsed,c=d.config,vm=p.format==='vmrk',columns=p.headers.map((h,i)=>[i,h]),typeVals=c.type===-1?[]:[...new Set(p.rows.map(r=>r.cells[c.type]?.trim()).filter(v=>v&&(!vm||!/^new\s+segment$/i.test(v))))].slice(0,1024);
  const cols=[[-1,tx('请选择','Choose column')],...columns];
  controls=`<div class="columns">
  ${menu(tx('时间列','Time column'),'time'+side,cols,c.time,vm)}
  ${menu(tx('事件码列','Event code column'),'code'+side,cols,c.code,vm)}
  ${menu(tx('时间单位','Time unit'),'unit'+side,['s','ms','sample0','sample1'].map(u=>[u,unitText(u)]),c.unit,vm)}
  ${c.unit.startsWith('sample')?numeric(tx('采样率 (Hz)','Sample rate (Hz)'),'rate'+side,c.rate,0,1e9,tx('按记录填写','Required')):`<div class="field">${tx('时间换算','Time conversion')}<span class="preview" style="margin:0;padding:9px">${c.unit==='ms'?'t ÷ 1000':'t'} → s</span></div>`}
  ${menu(tx('事件类型列','Type column'),'type'+side,[[-1,tx('不区分类型','No type column')],...columns],c.type,vm)}
  ${menu(tx('仅保留类型','Keep type'),'filter'+side,[['',tx('全部类型','All types')],...typeVals.map(t=>[t,t])],c.filter,c.type===-1)}
  </div>
  <label class="fieldrow check"><input type="checkbox" id="normalize${side}"${c.normalize?' checked':''}>${tx('去除数字码前的大写 S 和空格，如 S  11 → 11','Strip uppercase S and spaces before digits, e.g. S  11 → 11')}</label>
  ${vm?`<p class="hint" style="margin-top:10px">${tx('位置从 1 计。请查看对应 .vhdr 内的 SamplingInterval（µs），采样率为 1,000,000 除以该值。','Position starts at 1. Check SamplingInterval (µs) in the matching .vhdr. Divide 1,000,000 by that value for Hz.')}</p>`:''}
  ${p.warnings.length?`<p class="hint" style="margin-top:9px">${p.warnings.map(warnText).join(' ')}</p>`:''}
  <div class="preview"><strong>${tx('原文件预览 · 行号 / 时间 / 事件码','Source preview · line / time / code')}</strong>
  ${p.rows.filter(r=>(!vm||r.cells[0]!=='New Segment')&&(!c.filter||r.cells[c.type]?.trim()===c.filter)).slice(0,3).map(r=>`<span>${r.row} &nbsp; ${esc((r.cells[c.time]??'—').slice(0,70))} &nbsp; ${esc((r.cells[c.code]??'—').slice(0,70))}</span>`).join('')}</div>`;
 }else{
  controls=`<p class="hint">${side==='A'?tx('表格需有表头，例如 onset 和 code。每行一个事件，按时间先后排列。','Include a header such as onset and code. List one event per row in time order.'):tx('使用同一次记录。VMRK 需要采样率，无需选择 EEG 波形。','Use the same run. VMRK needs the recording rate. No EEG waveform is needed.')}</p>`;
 }
 return `<section class="panel file-card"><div class="inline"><span class="index">${side}</span><h2>${title}</h2></div>${selector}${errors[side]?`<div class="notice error" role="alert">${describeError(errors[side])}</div>`:''}${controls}</section>`;
}
function setup(){
 return `<main class="wrap setup"><section class="hero spread"><div class="hero-left"><h1>${tx('核对两份事件日志','Compare two event logs')}</h1><p class="muted">${tx('请使用同一段连续实验的脱敏文件。UTF-8 编码，每份最多 8 MiB，筛选后每侧最多 20,000 条。','Use de-identified files from one continuous run. UTF-8, up to 8 MiB each and 20,000 selected events per side.')}</p></div><div class="inline hero-actions">${result?btn('cancel',tx('返回上次报告','Back to report'),'back'):''}</div></section>
 <div class="uploader">${sides.map(fileCard).join('')}</div>
 <section class="panel run-config"><h2>${tx('时间核对设置','Timing settings')}</h2>
 <div class="columns">${numeric(tx('允许的绝对残差 (ms)','Absolute tolerance (ms)'),'tol',conf.tol,.1,1000)}${menu(tx('时间对齐','Time alignment'),'mode',[['auto',tx('自动估计偏移与漂移','Estimate offset and drift')],['fixed',tx('手动设置固定偏移','Use a fixed offset')]],conf.mode)}${conf.mode==='auto'?numeric(tx('偏移搜索半径 (ms)','Offset search radius (ms)'),'max',conf.max,1,3600000):numeric(tx('固定 B − A (ms)','Fixed B − A (ms)'),'fixed',conf.fixed,-86400000,86400000)}</div>
 <p class="hint">${tx('容差范围 0.1–1,000 ms，按实验协议设置。','Tolerance range 0.1–1,000 ms. Use your protocol to set it. ')}${conf.mode==='auto'?tx('自动搜索范围为 ±1 至 ±3,600,000 ms。周期重复码可能错位，建议用独立同步信号核实。','Automatic radius 1–3,600,000 ms. Verify periodic sequences with an independent sync signal.'):tx('固定偏移范围为 ±86,400,000 ms。此模式不校正漂移。','Allowed fixed offset ±86,400,000 ms. Drift is left uncorrected.')}</p></section>
 <div id="errors">${errors.main?`<div class="notice error" role="alert">${describeError(errors.main)}</div>`:''}</div>
 <div class="actions">${plain('sampleA',tx('下载示例 TSV','Example TSV'))}${plain('sampleB',tx('下载示例 VMRK','Example VMRK'))}${btn('run',tx('开始核对','Compare events'),'check','primary')}</div></main>`;
}
function clearData(){
 ++serial;
 draft={A:null,B:null};result=null;pending={};errors={};conf={tol:'10',mode:'auto',max:'30000',fixed:'0'};view='setup';render();
}
function openSetup(){
 ++serial;
 view='setup';errors={};pending={};
 draft={A:null,B:null};
 if(result&&!result.demo){
  for(const s of sides)draft[s]={...result[s],config:{...result[s].config}};
  conf={...result.conf};
 }else conf={tol:'10',mode:'auto',max:'30000',fixed:'0'};
 render();
}
function createSource(filename,text,rate=''){
 const p=MarkerRead.parse(text,filename);
 return {name:filename,parsed:p,config:{...p.defaults,rate,normalize:p.format==='vmrk'}};
}
async function acceptFile(side,file){
 if(!file)return;
 const ticket={serial};
 pending[side]=ticket;draft[side]=null;delete errors[side];delete errors.main;render();
 try{
  if(!/\.(csv|tsv|vmrk)$/i.test(file.name))throw {code:'FILE'};
  if(file.size>8388608)throw {code:'LIMIT'};
  const bytes=await file.arrayBuffer();
  if(ticket!==pending[side]||ticket.serial!==serial)return;
  let text;
  try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{throw {code:'ENCODING'};}
  draft[side]=createSource(file.name,text);
 }catch(e){
  if(ticket!==pending[side]||ticket.serial!==serial)return;
  errors[side]={side,code:e.code||'READ',row:e.row};
 }
 if(ticket===pending[side]&&ticket.serial===serial){delete pending[side];render();}
}
function run(demo=false){
 const counts={ok:0,late:0,missing:0,extra:0,ambiguous:0};
 if(pending.A||pending.B)return;
 delete errors.main;
 if(!draft.A||!draft.B){
  if(!errors.A&&!errors.B)errors.main={code:'REQUIRED'};
  render();document.querySelector('.notice.error')?.scrollIntoView({block:'center'});return;
 }
 errors={};
 const values={};
 for(const side of sides){
  const d=draft[side];
  try{
   values[side]=MarkerRead.extract(d.parsed,d.config);
   if(values[side].events.length>20000)throw {code:'COUNT'};
  }catch(e){errors[side]={side,code:e.code||'BAD',row:e.row};}
 }
 if(errors.A||errors.B){render();document.querySelector('.notice.error')?.scrollIntoView({block:'center'});return;}
 const toleranceMs=Number(conf.tol),maxOffsetMs=conf.mode==='auto'?Number(conf.max):30000,offsetMs=conf.mode==='auto'?null:Number(conf.fixed);
 if(!(toleranceMs>=.1&&toleranceMs<=1000&&maxOffsetMs>=1&&maxOffsetMs<=3600000&&(offsetMs===null||(conf.fixed.trim()!==''&&Math.abs(offsetMs)<=86400000)))){
  errors.main={code:'SETTINGS'};render();return;
 }
 let analysis;
 try{analysis=MarkerCore.analyze(values.A.events,values.B.events,{toleranceMs,maxOffsetMs,offsetMs});}catch(e){errors.main={code:'BAD'};render();return;}
 const issues=[],all=[],byStatus={ok:[],missing:[],extra:[],late:[],ambiguous:[]};
 analysis.items.forEach((item,i)=>{counts[item.status]++;all.push(i);byStatus[item.status].push(i);if(item.status!=='ok')issues.push(i);});
 result={A:{...draft.A,...values.A},B:{...draft.B,...values.B},demo,analysis,counts,issues,all,byStatus,conf:{...conf},toleranceMs};
 draft={A:null,B:null};++serial;errors={};pending={};filter=issues.length?'issues':'all';page=0;selected=-1;view='report';render();window.scrollTo(0,0);
}
function showDemo(){
 ++serial;errors={};pending={};conf={tol:'10',mode:'auto',max:'30000',fixed:'0'};
 const {a,b,rate}=MarkerDemo;
 draft={A:createSource(a.filename,a.text),B:createSource(b.filename,b.text,String(rate))};run(true);
}
const metric=(label,v,unit,detail,ic,cls='')=>`<div class="metric ${cls}"><dt class="metric-top">${icon(ic)}${label}</dt><dd>${v}${unit?`<span>${unit}</span>`:''}</dd><div class="subline">${detail}</div></div>`;
const pill=status=>`<span class="status ${status}"><i class="token"></i>${statusText(status)}</span>`;
function describeSource(s){
 const d=result[s],c=d.config,h=d.parsed.headers;
 const hz=c.unit.startsWith('sample')?' · '+esc(c.rate)+' Hz':'';
 return `<div><strong>${s} · <bdi>${esc(d.name)}</bdi></strong><p>${tx('时间列','Time')} ${esc(h[c.time])} (${unitText(c.unit)}${hz})<br>${tx('事件码列','Code')} ${esc(h[c.code])} · ${tx('类型筛选','Type filter')} ${c.filter?esc(h[c.type])+' = '+esc(c.filter):tx('全部','All')}<br>${tx('去除 S 前缀','Strip S prefix')} ${c.normalize?tx('是','On'):tx('否','Off')} · ${tx('保留','Kept')} ${d.events.length} · ${tx('跳过','Skipped')} ${d.skipped}</p></div>`;
}
function describeFit(){
 const r=result.analysis;
 const windowText=Number.isFinite(r.windowMs)?` · ${tx('配对窗','Pairing window')} ±${number(r.windowMs,1)} ms`:'';
 const radius=result.conf.mode==='auto'?` · ${tx('搜索范围','Offset range')} ±${esc(result.conf.max)} ms`:'';
 return `${methodText(r.method)}${radius}${windowText} · ${tx('容差','Tolerance')} ±${result.toleranceMs} ms`;
}
function tableHead(){
 const cols=[tx('核对结果','Result'),tx('A 行号','A line'),tx('A 原码','A code'),tx('A 时间 (s)','A time (s)'),tx('B 行号','B line'),tx('B 原码','B code'),tx('B 时间 (s)','B time (s)'),tx('原差 (ms)','Raw Δ (ms)'),tx('残差 (ms)','Residual (ms)')];
 return `<thead><tr>${cols.map(t=>`<th scope="col">${t}</th>`).join('')}</tr></thead>`;
}
const orig=e=>e?.rawCode??e?.code??'—';
function markupRow(i,print=false){
 const item=result.analysis.items[i],a=result.A.events[item.a],b=result.B.events[item.b];
 return `<tr class="${item.status}${!print&&i===selected?' focus':''}"${print?'':` id="row${i}" tabindex="-1"`}><td>${pill(item.status)}</td><td>${a?.row??'—'}</td><td class="code">${esc(orig(a))}</td><td>${number(a?.t,4)}</td><td>${b?.row??'—'}</td><td class="code">${esc(orig(b))}</td><td>${number(b?.t,4)}</td><td>${number(item.deltaMs,2,true)}</td><td class="${item.status==='late'?'emph':''}">${number(item.residualMs,2,true)}</td></tr>`;
}
function report(){
 const {A,B,counts,analysis:r,demo,issues,all,toleranceMs}=result,n=issues.length,paired=counts.ok+counts.late;
 const notes=[...r.warnings.map(warnText),...sides.flatMap(s=>result[s].warnings.map(w=>s+' · '+warnText(w)))];
 if(r.confidence==='low')notes.unshift(tx('配对证据不足。请先用独立的同步标记复核，不能据此确定漏标或多标。','Insufficient matching evidence. Check independent timing markers before concluding that triggers are missing or extra.'));
 const method=methodText(r.method);
 const legend=tx('残差超限','Out of tolerance');
 const ref=Number.isFinite(r.referenceSec)?tx('在 A 时间 ','At A ')+number(r.referenceSec,3)+' s':tx('参考时刻未知','Reference unavailable');
 const statusNames=['missing','extra','late','ambiguous'];
 return `<main class="wrap">
 <section class="hero spread"><div class="hero-left"><div class="inline heading"><h1>${tx('脑电事件核对','EEG event check')}</h1>${demo?`<span class="chip">${tx('合成示例','Synthetic demo')}</span>`:`<span class="chip teal">${tx('本机记录','Local files')}</span>`}</div>
 <div class="files">${sides.map(s=>`<div class="fileTag"><strong>${s}</strong><bdi class="filename" title="${esc(result[s].name)}">${esc(result[s].name)}</bdi><span>· ${result[s].events.length} ${tx('条','events')}</span></div>`).join('')}</div></div>
 <div class="inline hero-actions">${btn('print',tx('打印报告','Print report'),'print')}${btn('edit',demo?tx('导入我的数据','Use my data'):tx('更换文件或设置','Files and settings'),demo?'upload':'tune','primary')}</div></section>
 ${notes.length?`<div class="notice" role="status"><strong>${tx('请留意','Review before interpreting')}</strong><ul>${notes.map(n=>`<li>${n}</li>`).join('')}</ul></div>`:''}
 <dl class="panel stats">
 ${metric(tx('待复核','Needs review'),n,'',tx('共 '+all.length+' 条核对记录',all.length+' comparison rows'),'flag',n?'warn':'good')}
 ${metric(tx('容差内','In tolerance'),counts.ok,'',tx('配对 '+paired+' 组，容差 ±'+toleranceMs+' ms',paired+' pairs · ±'+toleranceMs+' ms'),'ok','good')}
 ${metric(tx('相对偏移','Relative offset'),number(r.offsetMs,2,true),Number.isFinite(r.offsetMs)?'ms':'',ref,'time')}
 ${metric(tx('相对漂移','Relative drift'),number(r.driftPpm,2,true),Number.isFinite(r.driftPpm)?'ppm':'',method,'trend')}
 </dl>
 <div class="visuals"><section class="panel chart-card"><div class="spread chart-title"><h2>${tx('事件时间残差','Event timing residuals')}</h2><div class="legend"><span><i></i>${tx('容差内','In tolerance')}</span><span><i class="outlier"></i>${legend}</span></div></div>
 <div id="chart"></div><p class="chart-foot">${tx('原差 = 采集时间 B − 刺激时间 A。残差 = 原差 − 预期时间差。正值表示采集端标记相对预期偏晚。','Raw Δ = recording time B − stimulus time A. Residual = raw Δ − modeled difference. Positive values indicate later markers.')}</p></section>
 <section class="panel insight"><div class="spread"><h2>${tx('复核清单','Review list')}</h2><span class="stamp${r.confidence!=='high'?' caution':''}">${tx('配对证据','Evidence · ')}${confidenceText(r.confidence)}</span></div>
 <p class="muted">${tx('选择一类记录，查看两侧原始行号。','Select a category to inspect source lines.')}</p>
 <div class="issue-list">${statusNames.map(s=>`<button type="button" data-filter="${s}" class="issue-line ${s}" aria-pressed="${filter===s}" ${counts[s]?'':'disabled'}><span class="token"></span>${statusText(s)}<span class="count">${counts[s]}</span>${icon('next')}</button>`).join('')}</div>
 <p class="small">${tx('两侧数量相同也可能错位。单边记录需对照事件码与筛选条件。日志偏移无法单独确定硬件延迟。','Equal counts can hide mismatches. Check codes and filters for unmatched events. Logs alone cannot establish hardware latency.')}</p></section></div>
 <section id="review" class="panel table-card"><div class="spread table-top"><div class="inline"><h2>${tx('源行对照','Source lines')}</h2>
 <div class="tabs"><button id="issues" aria-pressed="${filter==='issues'}">${tx('待复核','Review')} ${n}</button><button id="all" aria-pressed="${filter==='all'}">${tx('全部','All')} ${all.length}</button></div>
 <span id="subset" class="chip" hidden></span></div>
 <div class="inline no-print">${btn('csv',tx('导出待复核 CSV','Review CSV'),'save','mini')}${btn('allCsv',tx('导出全部 CSV','All rows CSV'),'save','mini')}</div></div>
 <div id="regularTable"><p class="swipe-hint" id="swipeHint" hidden>${tx('左右滑动表格，查看两侧时间差与残差。','Swipe the table to see both times and the residual.')}</p><div id="tableFrame" class="table-wrap" tabindex="0" aria-label="${tx('左右滚动查看完整表格','Scroll horizontally for all columns')}"><table>${tableHead()}<tbody id="tableBody"></tbody></table></div>
 <div class="spread table-end"><span>${tx('源行从 1 计，含表头与空行。导出前请确认已脱敏。','Line numbers start at 1 and include headers and blanks. De-identify before export.')}</span><div class="inline">${btn('prev',tx('上一页','Prev'),'','mini')}<span id="position" role="status"></span>${btn('next',tx('下一页','Next'),'','mini')}</div></div></div>
 <div class="print-only">${n?`<table>${tableHead()}<tbody>${issues.slice(0,200).map(i=>markupRow(i,true)).join('')}</tbody></table>`:''}<p class="print-note">${n>200?tx('仅打印前 200 条待复核记录。完整内容请导出 CSV。','First 200 review rows only. Use CSV for the full list.'):tx('仅列待复核记录，共 '+n+' 条。源行从 1 计，含表头。','Review rows only ('+n+'). Lines start at 1 and include headers.')}</p></div></section>
 <details class="panel section no-print"><summary>${tx('核对参数与输入说明','Settings and file details')}</summary><div class="details"><div class="detail-grid">${sides.map(describeSource).join('')}</div>
 <h3>${tx('本次核对','This comparison')}</h3><p>${describeFit()}</p>
 <p>${tx('保留两侧原始码。CSV 中类似公式或以英文单引号开头的事件码会再加一个英文单引号，建议将码值列作为文本导入，避免前导零丢失。','Original codes are shown. CSV prefixes formula-like codes and codes starting with an apostrophe with one extra apostrophe. Import code columns as text to preserve leading zeros.')}</p>
 ${demo?`<h3>${tx('合成数据真值','Synthetic ground truth')}</h3><p>${tx('合成两端各 100 条标记。A 为 0 秒时偏移 +180 ms，注入 +80 ppm 漂移、抖动和采样量化。去掉第 37 个事件，增加码 99，给第 68 个事件增加 44 ms 延迟。拟合值会与注入值略有差别。','100 events per stream. Injected +180 ms at A = 0 s, +80 ppm drift, jitter and sample quantization. Event 37 was omitted, code 99 inserted and event 68 delayed by 44 ms. Fitted values may differ from these inputs.')}</p><div class="inline">${plain('sampleA',tx('下载示例 TSV','Download TSV'))}${plain('sampleB',tx('下载示例 VMRK','Download VMRK'))}</div>`:''}</div></details>
 <section class="print-only section"><h3>${tx('核对参数','Settings')}</h3><p>${describeFit()}</p><div class="detail-grid">${sides.map(describeSource).join('')}</div><p>${tx('报告仅供科研数据核对。依据连续记录内的同码事件配对。重复周期需独立核验。','Research use only. Same-code matches within one continuous run. Independently verify periodic sequences.')}</p></section></main>`;
}
let printing=false;
function refreshHint(){
 const frame=$('tableFrame');
 if(!frame)return;
 $('swipeHint').hidden=frame.scrollWidth<=frame.clientWidth+1;
}
function draw(){
 if(view!=='report'||!$('chart'))return;
 const r=result.analysis;
 MarkerChart.draw($('chart'),{items:r.items,a:result.A.events,b:result.B.events,toleranceMs:result.toleranceMs,offsetMs:r.offsetMs,referenceSec:r.referenceSec,driftPpm:r.driftPpm,english,printing:printing||!!window.matchMedia?.('print')?.matches,onChoose:choose});
 refreshHint();
}
const PAGE=50;
function visibleRows(){return filter==='all'?result.all:filter==='issues'?result.issues:result.byStatus[filter];}
function paintRows(){
 const rows=visibleRows(),n=rows.length;
 const start=page*PAGE,end=Math.min(start+PAGE,n);
 $('tableBody').innerHTML=n?rows.slice(start,end).map(i=>markupRow(i)).join(''):`<tr><td class="empty" colspan="9">${tx('此筛选条件下没有记录。','No records in this selection.')}</td></tr>`;
 $('position').textContent=n?`${start+1}–${end} / ${n}`:'0 / 0';
 $('prev').disabled=page===0;$('next').disabled=end===n;
 $('prev').hidden=$('next').hidden=n<=PAGE;
 $('issues').setAttribute('aria-pressed',String(filter==='issues'));
 $('all').setAttribute('aria-pressed',String(filter==='all'));
 $('subset').hidden=filter==='issues'||filter==='all';
 $('subset').textContent=statusText(filter)||'';
 refreshHint();
 document.querySelectorAll('[data-filter]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.filter===filter)));
}
function choose(i){
 const item=result.analysis.items[i];
 if(!item)return;
 filter=item.status==='ok'?'all':'issues';selected=i;page=Math.floor(visibleRows().indexOf(i)/PAGE);paintRows();
 const row=$('row'+i);
 row.focus({preventScroll:true});row.scrollIntoView({block:'center',inline:'nearest'});
}
function changeFilter(value,scroll=false){
 filter=value;page=0;selected=-1;paintRows();
 if(scroll)$('review').scrollIntoView({block:'nearest'});
}
function save(name,text,mime){
 const url=URL.createObjectURL(new Blob([text],{type:mime}));
 const a=document.createElement('a');a.download=name;a.href=url;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);
}
function downloadCSV(all){
 const rows=all?result.all:result.issues,r=result.analysis;
 const lines=['status,A_row,A_code,A_time_s,B_row,B_code,B_time_s,delta_B_minus_A_ms,residual_ms,A_match_code,B_match_code,tolerance_ms,fit_method,fit_evidence,reference_A_s,offset_ms,drift_ppm,association_window_ms,flags'];
 const protect=v=>{
  let t=String(v??'');if(t.startsWith("'")||/^[\s\u200b-\u200f\u202a-\u202e\ufeff]*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20]/u.test(t)||/^[\t\r\n]/.test(t))t="'"+t;
  return '"'+t.replace(/"/g,'""')+'"';
 };
 const precise=v=>Number.isFinite(v)?String(+v.toFixed(9)):'';
 const flags=protect([...r.warnings,...sides.flatMap(s=>result[s].warnings.map(w=>s+'_'+w))].join('|'));
 for(const i of rows){
  const x=r.items[i],a=result.A.events[x.a],b=result.B.events[x.b];
  lines.push([x.status,a?.row,protect(a?.rawCode??a?.code),precise(a?.t),b?.row,protect(b?.rawCode??b?.code),precise(b?.t),precise(x.deltaMs),precise(x.residualMs),protect(a?.code),protect(b?.code),result.toleranceMs,r.method,r.confidence,precise(r.referenceSec),precise(r.offsetMs),precise(r.driftPpm),precise(r.windowMs),flags].join(','));
 }
 save('marker-check-'+(all?'all':'review')+'.csv','\uFEFF'+lines.join('\r\n')+'\r\n','text/csv;charset=utf-8');
}
function click(id,fn){const el=$(id);if(el)el.addEventListener('click',fn);}
function bindSetup(){
 for(const s of sides){
  const input=$('file'+s),drop=$('drop'+s);
  input.onchange=()=>acceptFile(s,input.files[0]);
  drop.ondragover=e=>{e.preventDefault();drop.classList.add('active');};
  drop.ondragleave=()=>drop.classList.remove('active');
  drop.ondrop=e=>{e.preventDefault();drop.classList.remove('active');acceptFile(s,e.dataTransfer.files[0]);};
  const source=draft[s];
  if(source){
   for(const key of ['time','code','type','filter','unit','normalize','rate']){
    const node=$(key+s);if(!node)continue;
    const change=()=>{
     if(key==='type')source.config.filter='';
     source.config[key]=key==='normalize'?node.checked:['time','code','type'].includes(key)?Number(node.value):node.value;
     delete errors[s];delete errors.main;
     if(key!=='rate'){render();$(key+s)?.focus({preventScroll:true});}
    };
    node.addEventListener(key==='rate'?'input':'change',change);
   }
  }
 }
 for(const key of ['mode','max','fixed','tol']){
  const el=$(key);if(!el)continue;
  el.addEventListener(key==='mode'?'change':'input',()=>{conf[key]=el.value;delete errors.main;if(key==='mode'){render();$('mode').focus({preventScroll:true});}});
 }
 $('run').disabled=!!(pending.A||pending.B);
 click('run',()=>run(false));
 click('cancel',()=>{++serial;pending={};draft={A:null,B:null};errors={};view='report';render();window.scrollTo(0,0);});
}
function render(){
 document.documentElement.lang=english?'en':'zh-CN';
 document.title='Marker Check · '+tx('脑电事件核对','EEG event check');
 app.innerHTML=header()+(view==='report'?report():setup())+footer()+methodDialog();
 click('lang',()=>{english=!english;render();$('lang').focus({preventScroll:true});});
 click('help',()=>$('method').showModal());
 click('closeHelp',()=>$('method').close());
 click('dismiss',()=>$('method').close());
 click('sampleA',()=>save(MarkerDemo.a.filename,MarkerDemo.a.text,'text/tab-separated-values;charset=utf-8'));
 click('sampleB',()=>save(MarkerDemo.b.filename,MarkerDemo.b.text,'text/plain;charset=utf-8'));
 click('clear',()=>{clearData();window.scrollTo(0,0);});
 click('demo',showDemo);
 if(view==='setup'){bindSetup();return;}
 click('edit',()=>{openSetup();window.scrollTo(0,0);});click('print',()=>window.print());
 click('issues',()=>changeFilter('issues'));click('all',()=>changeFilter('all'));
 click('csv',()=>downloadCSV(false));click('allCsv',()=>downloadCSV(true));
 click('next',()=>{if((page+1)*PAGE<visibleRows().length){page++;paintRows();$('review').scrollIntoView({block:'start'});}});
 click('prev',()=>{if(page>0){page--;paintRows();$('review').scrollIntoView({block:'start'});}});
 document.querySelectorAll('[data-filter]').forEach(b=>b.addEventListener('click',()=>changeFilter(filter===b.dataset.filter?'issues':b.dataset.filter,true)));
 paintRows();draw();
}
let resizeRequest;
addEventListener('resize',()=>{cancelAnimationFrame(resizeRequest);resizeRequest=requestAnimationFrame(draw);});
addEventListener('beforeprint',()=>{printing=true;draw();});
addEventListener('afterprint',()=>{printing=false;draw();});
window.matchMedia?.('print')?.addEventListener?.('change',draw);
addEventListener('dragover',e=>e.preventDefault());
addEventListener('drop',e=>e.preventDefault());
showDemo();
})();

