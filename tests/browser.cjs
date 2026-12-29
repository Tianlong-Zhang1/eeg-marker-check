// Local end-to-end verification. Requires Node, Playwright and an installed Chrome.
// Run from any working directory with node tests/browser.cjs [path/to/index.html].
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');
const base = path.resolve(__dirname, '..');
const out = path.join(base, 'browser-qa');
const html = path.resolve(process.argv[2] || path.join(base, 'index.html'));
const file = pathToFileURL(html).href;
const truth = JSON.parse(fs.readFileSync(path.join(base,'examples','truth.json')));
const expected = Object.values(truth.expected).reduce((a, b) => a + b, 0);
const sha = data => crypto.createHash('sha256').update(data).digest('hex');
const inputBefore = fs.readFileSync(html);
fs.mkdirSync(out,{recursive:true});
const record = {sha256:sha(inputBefore), files:[], cases:[], network:[], jsErrors:[], consoleErrors:[], dialogs:[]};
const note = (name,value) => { record[name] = value; };
const save = () => fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(record,null,2)+'\n');
const compact = s => s.replaceAll(file,'<app>').replaceAll(path.dirname(html),'<app-dir>').replaceAll(base,'<src>');
const pauseRender = p => p.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
const body = p => p.locator('body').innerText();
const visible = (p,sel) => p.locator(sel).first().isVisible();
const click = (p,sel) => p.locator(sel).first().click();
const screenshot = (p,name) => p.screenshot({path:path.join(out,name+'.png'),fullPage:true,animations:'disabled'});
const assertLayout = async p => {
  const dim = await p.evaluate(() => ({viewport:innerWidth, page:document.documentElement.scrollWidth, height:document.documentElement.scrollHeight}));
  assert.ok(dim.page<=dim.viewport+1,'Body overflow '+JSON.stringify(dim));
  return dim;
};
function parseCsv(text) {
  const result=[];
  let row=[], field='', quoted=false;
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(c==='"'){
      if(quoted && text[i+1]==='"'){field+='"';i++;}
      else quoted=!quoted;
    }else if(!quoted && (c===',' || c==='\r' || c==='\n')){
      row.push(field);field='';
      if(c!==','){ if(c==='\r' && text[i+1]==='\n')i++; result.push(row);row=[]; }
    }else field+=c;
  }
  if(field.length || row.length){row.push(field);result.push(row);}
  assert.equal(quoted,false,'Unclosed CSV quote');
  assert.ok(result.every(r=>r.length===result[0].length),'Ragged CSV rows');
  return result;
}
async function download(p,id,name) {
  const [item] = await Promise.all([p.waitForEvent('download'),click(p,id)]);
  assert.equal(await item.failure(),null);
  const target = path.join(out,name+'.csv');
  await item.saveAs(target);
  const bytes = fs.readFileSync(target);
  assert.deepEqual([...bytes.subarray(0,3)],[239,187,191],'Missing UTF-8 BOM');
  const text = new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  const rows = parseCsv(text);
  record.files.push({name,filename:item.suggestedFilename(),bytes:bytes.length,records:rows.length-1,headers:rows[0]});
  return rows;
}
async function openSetup(p) {
  if(await visible(p,'#edit'))await click(p,'#edit');
  await p.locator('#fileA').waitFor({state:'attached'});
}
async function upload(p,side,name,text) {
  const payload={name,mimeType:'text/plain',buffer:Buffer.from(text,'utf8')};
  await p.locator('#file'+side).setInputFiles(payload);
  await pauseRender(p);
  await p.waitForFunction(n=>document.body.innerText.includes(n)||document.querySelector('.notice.error'),name);
}
function literalTable(delta) {
  const codes = ['=1+1','<b>literal</b>','+3','-5','@code','汉字','A,B','A"B','007',"'=1+1","''=1+1","'label"];
  return 'onset,code\r\n'+Array.from({length:40},(_,i)=>{
    const value=(codes[i] || 'C'+i).replaceAll('"','""');
    return ((i*1.15+delta).toFixed(4))+',"'+value+'"';
  }).join('\r\n')+'\r\n';
}
function seededCsv(n,delta) {
  return 'onset,code\n'+Array.from({length:n},(_,i)=>
    ((i*0.387+delta).toFixed(4))+',K'+i).join('\n')+'\n';
}
const ex = f => fs.readFileSync(path.join(base,'examples','synthetic-oddball.'+f),'utf8');
const checkWarnings = async p => {
  assert.ok(!(await visible(p,'#tableBody tr')),'Invalid input replaced by result table');
  const err=await p.locator('.notice.error, [role=alert]').first().innerText();
  assert.ok(err.trim().length>1);
  return err;
};
async function main() {
  const browser = await chromium.launch({channel:'chrome',headless:true,chromiumSandbox:true,args:[
    '--disable-background-networking','--disable-component-update','--no-first-run'
  ]});
  record.chrome=browser.version();
  try {
    const test = async (name,fn,options={}) => {
      const context=await browser.newContext({offline:true,acceptDownloads:true,
        viewport:{width:1440,height:1000},locale:'zh-CN',...options});
      const page=await context.newPage();
      page.setDefaultTimeout(4200);
      page.on('pageerror',e=>record.jsErrors.push(compact(e.message)));
      page.on('console',m=>{if(m.type()==='error')record.consoleErrors.push(compact(m.text()));});
      page.on('dialog',async d=>{record.dialogs.push(d.message());await d.accept();});
      page.on('request',r=>{if(!/^(data|blob):/.test(r.url()) && r.url().split('?')[0]!==file)record.network.push(compact(r.url()));});
      const item = {name};
      record.cases.push(item);
      try {
        await page.goto(file,{waitUntil:'load'});
        await pauseRender(page);
        await fn(page);
        item.ok=true;
      } catch(e) {
        item.ok=false;
        item.message=compact(e.message);
        item.body=compact((await body(page).catch(()=>''))).slice(0,1600);
        await screenshot(page,'failure-'+name).catch(()=>{});
      } finally {
        await context.close();
        console.log(name,item.ok?'PASS':'FAIL '+item.message);
        save();
      }
    };
    await test('truth',async p=>{
      note('desktop',await assertLayout(p));
      assert.ok(!(await visible(p,'#swipeHint')));
      await screenshot(p,'desktop-zh');
      assert.ok((await body(p)).includes('98'));
      assert.equal(await p.locator('#tableBody tr').count(),truth.anomalies.length);
      const anomalies=await p.locator('#tableBody tr').allInnerTexts();
      note('anomalies',anomalies);
      for(const row of truth.anomalies) {
        const match=anomalies.find(s=>[row.aRow,row.bRow,row.code].filter(x=>x!=null).every(x=>s.match(/\d+/g)?.includes(String(x))));
        assert.ok(match,'Unlocated source row '+JSON.stringify(row));
      }
      const csv=await download(p,'#csv','demo-issues');
      assert.equal(csv.length,truth.anomalies.length+1);
      const all=await download(p,'#allCsv','demo-all');
      assert.equal(all.length,expected+1);
      assert.deepEqual(all[0],csv[0]);
      for(const row of csv.slice(1))assert.ok(all.some(r=>JSON.stringify(r)===JSON.stringify(row)));
      const objects=all.slice(1).map(row=>Object.fromEntries(all[0].map((key,i)=>[key,row[i]])));
      for(const [status,count] of Object.entries(truth.expected))assert.equal(objects.filter(x=>x.status===status).length,count);
      for(const a of truth.anomalies) {
        const item=objects.find(x=>x.status===a.status);
        assert.equal(item.A_row,a.aRow==null?'':String(a.aRow));
        assert.equal(item.B_row,a.bRow==null?'':String(a.bRow));
        if(a.status==='late'){
          assert.ok(Math.abs(Number(item.delta_B_minus_A_ms)-230)<.01);
          assert.ok(Math.abs(Number(item.residual_ms)-a.injectedDelayMs)<1);
        } else {
          assert.equal(item.delta_B_minus_A_ms,'');
          assert.equal(item.residual_ms,'');
        }
      }
      for(const key of ['A_row','B_row']) {
        const indexes=objects.map(x=>x[key]).filter(Boolean).map(Number);
        assert.equal(indexes.length,100);
        assert.equal(new Set(indexes).size,100);
        assert.ok(indexes.every((x,i)=>i===0||x>indexes[i-1]),'Unordered '+key);
      }
      await click(p,'#all');
      assert.ok(await p.locator('#tableBody tr').count()>3);
      await click(p,'#issues');
      assert.equal(await p.locator('#tableBody tr').count(),3);
      assert.ok(await visible(p,'#chart svg'));
      await click(p,'#lang');
      await pauseRender(p);
      note('enHeading',await p.locator('h1').innerText());
      assert.match(record.enHeading,/[A-Za-z]{2,}/);
      assert.equal(await p.locator('#tableBody tr').count(),3);
      await assertLayout(p);
      await screenshot(p,'desktop-en');
      await click(p,'#lang');
      await pauseRender(p);
      assert.match(await p.locator('h1').innerText(),/[\u4e00-\u9fa5]/);
    });
    await test('chart',async p=>{
      const tip=p.locator('#chart [role="status"]');
      for(const [label,line] of [['仅 A','38'],['仅 B','64']]) {
        const target=p.locator('#chart text').filter({hasText:label}).first();
        await target.hover();
        await tip.waitFor();
        assert.match(await tip.innerText(),new RegExp('第\\s*'+line+'\\s*行'));
        await target.click();
        await p.locator('#tableBody .focus').first().waitFor();
        assert.ok((await p.locator('#tableBody .focus').first().innerText()).includes(line));
      }
      await p.mouse.move(5,5);
      const plot=p.locator('#chart svg').first();
      await plot.focus();
      for(const key of ['Home','ArrowDown','ArrowDown'])await p.keyboard.press(key);
      assert.match(await tip.innerText(),/第\s*64\s*行/);
      await p.keyboard.press('Enter');
      await p.locator('#tableBody .focus').first().waitFor();
      assert.ok((await p.locator('#tableBody .focus').first().innerText()).includes('64'));
    });
    await test('locale',async p=>{
      for(const lang of ['en','zh']){
        await p.goto(file+'?lang='+lang);
        await pauseRender(p);
        assert.equal(await p.locator('html').getAttribute('lang'),lang==='en'?'en':'zh-CN');
        assert.match(await p.locator('h1').innerText(),lang==='en'?/EEG event check/:/脑电事件核对/);
        assert.equal(await p.locator('#tableBody tr').count(),3);
      }
    });
    await test('print',async p=>{
      await p.evaluate(()=>{window.print=()=>{window.__printed=true;};});
      await click(p,'#print');
      assert.ok(await p.evaluate(()=>window.__printed));
      await p.emulateMedia({media:'print'});
      await pauseRender(p);
      await p.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));
      assert.equal(await p.locator('#chart svg').getAttribute('viewBox'),'0 0 670 248');
      const printed = await p.pdf({path:path.join(out,'print.pdf'),format:'A4',printBackground:true,preferCSSPageSize:true});
      assert.ok(printed.length>1000);
      note('printBytes',printed.length);
    });
    await test('reimport',async p=>{
      await openSetup(p);
      await upload(p,'A','qa-log.tsv',ex('tsv'));
      assert.ok(!(await body(p)).includes('synthetic-oddball.vmrk'),'Sample mixed with user data');
      if(await p.locator('#run').isEnabled()) {
        await click(p,'#run');
        record.oneSideError=await checkWarnings(p);
      }
      await upload(p,'B','qa-marker.vmrk',ex('vmrk'));
      await p.locator('#rateB').fill('1000');
      await screenshot(p,'setup');
      await click(p,'#run');
      await p.locator('#tableBody tr').first().waitFor();
      assert.equal(await p.locator('#tableBody tr').count(),3);
      const csv=await download(p,'#allCsv','reimport-all');
      assert.equal(csv.length,expected+1);
      const source=fs.readFileSync(path.join(out,'demo-all.csv'));
      assert.deepEqual(csv,parseCsv(new TextDecoder().decode(source)));
      const persistence = await p.evaluate(async()=>({
        local:localStorage.length,session:sessionStorage.length,
        databases:typeof indexedDB.databases==='function'?(await indexedDB.databases()).length:0
      }));
      assert.deepEqual(persistence,{local:0,session:0,databases:0},'User inputs persisted in browser profile');
      record.persistence=persistence;
      await click(p,'#clear');
      assert.doesNotMatch(await body(p),/qa-log|qa-marker/);
      await click(p,'#demo');
      assert.equal(await p.locator('#tableBody tr').count(),3);
    });
    await test('manual',async p=>{
      await openSetup(p);
      const logs = ['pulse,name,kind','0,01,stim','500,response,button','1000,02,stim','2000,03,stim','3000,04,stim','4000,05,stim'].join('\n');
      const samples = ['index,tag','50,01','550,02','1050,03','1570,04','2050,05'].join('\n');
      await upload(p,'A','manual.csv',logs);
      await upload(p,'B','receiver.csv',samples);
      await click(p,'#run');
      assert.match(await checkWarnings(p),/时间列|列|code|time/);
      for(const [key,val] of [['timeA','0'],['codeA','1'],['typeA','2'],['filterA','stim'],['unitA','ms'],['timeB','0'],['codeB','1'],['unitB','sample0']])
        await p.locator('#'+key).selectOption(val);
      await p.locator('#rateB').fill('500');
      await p.locator('#mode').selectOption('fixed');
      await p.locator('#fixed').fill('100');
      await click(p,'#run');
      await p.locator('#tableBody tr').first().waitFor();
      assert.equal(await p.locator('#tableBody tr.late').count(),1);
      const csv=await download(p,'#allCsv','manual');
      const data=csv.slice(1).map(r=>Object.fromEntries(csv[0].map((key,i)=>[key,r[i]])));
      assert.equal(data.length,5);
      assert.equal(data[3].A_row,'6');
      assert.equal(data[3].B_row,'5');
      assert.equal(data[3].A_code,'04');
      assert.equal(data[3].fit_method,'manual');
      assert.equal(data[3].residual_ms,'40');
      assert.equal(data[3].status,'late');
      assert.equal(data.filter(i=>i.status==='ok').length,4);
      await click(p,'#edit');
      assert.equal(await p.locator('#rateB').inputValue(),'500');
      assert.equal(await p.locator('#fixed').inputValue(),'100');
      await p.locator('#tol').fill('50');
      await click(p,'#run');
      await p.locator('#tableBody tr').first().waitFor();
      assert.equal(await p.locator('#tableBody tr.ok').count(),5);
    });
    await test('rate',async p=>{
      await openSetup(p);
      await upload(p,'A','qa-log.tsv',ex('tsv'));
      await upload(p,'B','qa-marker.vmrk',ex('vmrk'));
      assert.equal(await p.locator('#rateB').inputValue(),'','Unconfirmed sample rate defaulted');
      for(const value of ['','0','-1']) {
        await p.locator('#rateB').fill(value);
        if(await p.locator('#run').isEnabled()){
          await click(p,'#run');
          record['rateError'+value]=await checkWarnings(p);
        }
      }
    });
    await test('invalid-replacement',async p=>{
      await openSetup(p);
      await upload(p,'A','qa-A.csv',seededCsv(36,0));
      await upload(p,'B','qa-B.csv',seededCsv(36,0.125));
      await upload(p,'B','malformed.csv','onset,code\n0,x,more\n');
      await pauseRender(p);
      if(await p.locator('#run').isEnabled()) await click(p,'#run');
      record.parseError=await checkWarnings(p);
    });
    await test('segments',async p=>{
      await openSetup(p);
      await upload(p,'A','log-1.tsv',ex('tsv'));
      await upload(p,'B','two-runs.vmrk',ex('vmrk')+'Mk102=New Segment,,120000,1,0\r\n');
      record.segmentError=await checkWarnings(p);
      await upload(p,'B','reset.vmrk','[Marker Infos]\nMk1=Response,R 1,100,1,0\nMk2=New Segment,,1,1,0\nMk3=Stimulus,S 1,201,1,0');
      record.resetError=await checkWarnings(p);
      assert.match(record.resetError,/第 3 行|Line 3/);
    });
    await test('manual-warnings',async p=>{
      await openSetup(p);
      const raw=['time_ms,code,type',...Array.from({length:20},(_,i)=>i+',E'+i+',Stimulus')].join('\n');
      await upload(p,'A','log-unit.csv',raw);
      await upload(p,'B','recorded-unit.csv',raw.replace('time_ms','onset_s').replaceAll('Stimulus','Response'));
      await p.locator('#unitA').selectOption('s');
      await p.locator('#typeA').selectOption('-1');
      await click(p,'#run');
      assert.match(await body(p),/列名不一致/);
      assert.match(await body(p),/未按事件类型筛选/);
      await click(p,'#lang');
      assert.match(await body(p),/differs from the column heading/);
      assert.match(await body(p),/No type filter applied/);
      const rows=await download(p,'#allCsv','warnings-all');
      assert.equal(rows.length,21);
      assert.equal(rows[2][rows[0].indexOf('A_time_s')],'1');
      for(const f of ['A_UNIT_CONFLICT','A_TYPES_NOT_FILTERED','B_TYPES_NOT_FILTERED']){
        assert.ok(rows.slice(1).every(r=>r[rows[0].indexOf('flags')].split('|').includes(f)),f);
      }
      await assertLayout(p);
    });
    await test('ambiguous',async p=>{
      await openSetup(p);
      const series = d=>'onset,code\n'+Array.from({length:40},(_,i)=>(i+d).toFixed(3)+',11').join('\n')+'\n';
      await upload(p,'A','periodic-A.csv',series(0));
      await upload(p,'B','periodic-B.csv',series(.12));
      await click(p,'#run');
      await p.locator('#tableBody tr').first().waitFor();
      assert.ok(await visible(p,'.notice'));
      assert.match(await body(p),/配对证据不足/);
      assert.equal(await p.locator('#tableBody .ok').count(),0);
      const data=await download(p,'#csv','periodic-issues');
      assert.equal(data.length,81);
      assert.ok(data.slice(1).every(r=>r.some(v=>/ambiguous|待确认|待复核|不确定|歧义/i.test(v))));
      await assertLayout(p);
      await screenshot(p,'ambiguous');
    });
    await test('literal-codes',async p=>{
      await openSetup(p);
      await upload(p,'A','label-A.csv',literalTable(0));
      await upload(p,'B','label-B.csv',literalTable(.181));
      await click(p,'#run');
      await click(p,'#all');
      assert.ok((await body(p)).includes('<b>literal</b>'),'Markup-like values are not literal text');
      assert.equal(await p.locator('#tableBody b').count(),0);
      const rows=await download(p,'#allCsv','literal-all');
      assert.equal(rows.length,41);
      const cells=rows.slice(1).flat();
      for(const code of ['=1+1','+3','-5','@code']) {
        assert.ok(cells.some(x=>x.endsWith(code)),'Untraceable code '+code);
        assert.ok(!cells.includes(code),'Unsafe CSV cell '+code);
      }
      for(const code of ['<b>literal</b>','汉字','A,B','A"B','007'])assert.ok(cells.includes(code),'Lost code '+code);
      for (const key of ['A_code','B_code','A_match_code','B_match_code']) {
        const col=rows[0].indexOf(key);
        assert.deepEqual([1,10,11,12].map(i=>rows[i][col]),["'=1+1","''=1+1","'''=1+1","''label"]);
      }
    });
    await test('mobile',async p=>{
      note('mobile',await assertLayout(p));
      assert.ok(await visible(p,'#swipeHint'));
      await screenshot(p,'mobile-zh');
      await click(p,'#lang');
      await pauseRender(p);
      await assertLayout(p);
      await screenshot(p,'mobile-en');
      await openSetup(p);
      await upload(p,'A','qa-log.tsv',ex('tsv'));
      await upload(p,'B','qa-marker.vmrk',ex('vmrk'));
      await p.locator('#rateB').fill('1000');
      await assertLayout(p);
      await screenshot(p,'mobile-setup');
      await click(p,'#run');
      await p.locator('#tableBody tr').first().waitFor();
      assert.equal(await p.locator('#tableBody tr').count(),3);
      await assertLayout(p);
    },{viewport:{width:375,height:812},isMobile:true,hasTouch:true});
    await test('widths',async p=>{
      const dimensions=[];
      for(const lang of ['zh','en']) {
        if(lang==='en')await click(p,'#lang');
        for(const width of [320,390,550,768,851,1024,1280,1600]) {
          await p.setViewportSize({width,height:960});
          await pauseRender(p);
          const layout=await assertLayout(p);
          const measured=await p.evaluate(()=>{
            const plot=document.querySelector('#chart svg');
            const outside=[];
            if(!plot)return {outside:['No residual chart']};
            const rect=plot.getBoundingClientRect();
            for(const t of plot.querySelectorAll('text')){
              const r=t.getBoundingClientRect();
              if(r.left<rect.left-1||r.right>rect.right+1||r.top<rect.top-1||r.bottom>rect.bottom+1)outside.push(t.textContent);
            }
            for(const m of document.querySelectorAll('.metric dd')){
              if(m.scrollWidth>m.clientWidth+1)outside.push(m.textContent);
            }
            return {outside,chartWidth:Math.round(rect.width)};
          });
          dimensions.push({...layout,...measured,lang});
        }
      }
      record.widths=dimensions;
      assert.deepEqual(dimensions.filter(d=>d.outside.length),[]);
    });
    await test('large',async p=>{
      await openSetup(p);
      await upload(p,'A','long-A.csv',seededCsv(2000,0));
      await upload(p,'B','long-B.csv',seededCsv(2000,0.135));
      const t=Date.now();
      await click(p,'#run');
      await p.locator('#allCsv').waitFor();
      record.largeRunMs=Date.now()-t;
      const data=await download(p,'#allCsv','large-all');
      assert.equal(data.length,2001);
      await assertLayout(p);
    });
    record.unchanged=sha(fs.readFileSync(html))===record.sha256;
    record.passed=record.cases.every(c=>c.ok)&&!record.network.length&&!record.jsErrors.length&&!record.consoleErrors.length&&record.unchanged;
    save();
    console.log('offline network requests',record.network.length,'JS errors',record.jsErrors.length,'console errors',record.consoleErrors.length);
    if(!record.passed)process.exitCode=1;
  } finally { await browser.close(); }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
