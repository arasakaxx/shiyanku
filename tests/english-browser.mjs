import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {openLocalBuild,launchChrome,root} from './local-browser.mjs';
import {sampleDocs,sampleCases} from '../src/en/sample.mjs';
import {heldoutCases} from '../src/en/heldout.mjs';
import {sampleGlossary} from '../src/en/terms.mjs';
import {buildIndex,evaluate,median} from '../src/engine.mjs';

const index=buildIndex(sampleDocs), expected=[];
for(const [set,cases] of Object.entries({dev:sampleCases,held:heldoutCases}))
  for(const [config,terms] of Object.entries({off:[],on:sampleGlossary}))
    for(const mode of ['bm25','ngram','hybrid'])expected.push({set,config,mode,want:evaluate(index,cases,mode,terms)});
const server=await openLocalBuild(),out=resolve(root,'screenshots/en');
await mkdir(out,{recursive:true});
const percent=v=>(v*100).toLocaleString('en-US',{maximumFractionDigits:2})+'%';
async function verify(page,report){
  assert.equal(await page.locator('tr[data-mode]').count(),12);
  const measures=[];
  for(const {set,config,mode,want} of expected){
    const r=report.sets[set][config][mode];
    assert.deepEqual(r.results.map(q=>[q.rank,q.level]),want.results.map(q=>[q.rank,q.level]));
    const tr=page.locator('tr[data-set="'+set+'"][data-config="'+config+'"][data-mode="'+mode+'"]');
    const a=want.labels.answerable,u=want.labels.unknown,ms=median(r.results.map(q=>q.ms));
    assert.deepEqual(await tr.locator('td').allTextContents(),[percent(want.top1),percent(want.top3),want.mrr.toFixed(4),
      [a.found,a.possible,a.none].join('/'),[u.none,u.possible,u.found].join('/'),String(a.none),String(u.found),ms.toFixed(2)+' ms']);
    const {results,...metrics}=r;
    measures.push({set,config,mode,...metrics,maxMs:Math.max(...results.map(q=>q.ms))});
  }
  return measures;
}
async function run(width,height,label){
  const browser=await launchChrome();
  try{
    const ctx=await browser.newContext({viewport:{width,height},locale:'en-US',colorScheme:'light',acceptDownloads:true});
    const page=await ctx.newPage();page.setDefaultTimeout(8000);
    const errors=[],requests=[],external=[];
    ctx.on('request',r=>{requests.push(r.url());if(!r.url().startsWith(server.url)&&!r.url().startsWith('blob:')&&!r.url().startsWith('data:'))external.push(r.url());});
    page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
    const btn=name=>page.getByRole('button',{name,exact:true});
    const nav=name=>page.getByRole('navigation').getByRole('link',{name,exact:true}).click();
    const stored=()=>page.evaluate(async()=>{const {restore}=await import('./en/store.mjs');const s=await restore();return {names:s.docs.map(d=>d.name),groups:s.glossary,report:s.report,ms:s.ms,bytes:s.bytes,revision:s.revision};});
    const ready=()=>page.getByText('Offline ready',{exact:true}).waitFor();
    const closed=()=>page.locator('dialog').waitFor({state:'hidden'});
    const english=async()=>{
      const strings=await page.evaluate(()=>[document.title,document.body.innerText,...[...document.querySelectorAll('[aria-label],[title],[placeholder]')].flatMap(n=>['aria-label','title','placeholder'].map(k=>n.getAttribute(k)||''))].join('\n'));
      assert.doesNotMatch(strings,/\p{Script=Han}/u);
    };
    const screenshot=async name=>{
      await english();await page.evaluate(()=>document.fonts.ready);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name+' overflows');
      await page.screenshot({path:resolve(out,label+'-'+name+'.png')});
    };
    const focus=async selector=>page.locator(selector).first().evaluate(el=>window.scrollTo(0,el.getBoundingClientRect().top+scrollY-15));
    const ask=async q=>{await page.locator('#question').fill(q);await btn('Search').click();assert.equal(await page.locator('#question').inputValue(),q);};
    await page.goto(server.url);await ready();assert.equal(await page.locator('html').getAttribute('lang'),'en');
    await english();
    const firstRequests=server.logs.length;requests.length=0;
    await page.locator('#language').selectOption('zh');await page.getByText('離線就緒',{exact:true}).waitFor();
    await page.locator('#language').selectOption('en');await ready();
    assert.deepEqual(requests,[]);assert.deepEqual(server.logs.slice(firstRequests),[]);
    await btn('Load sample company').click();await btn('Run acceptance').waitFor();
    const initial=await stored();assert.equal(initial.names.length,31);assert.equal(initial.groups.length,0);assert.ok(initial.ms<2000);
    await page.waitForFunction(()=>!document.querySelector('#notice').textContent);
    await screenshot('documents');await btn('Run acceptance').click();await page.waitForSelector('#comparison');
    const report=(await stored()).report,measurements=await verify(page,report);
    await page.locator('#set-select').selectOption('held');await focus('.result-stats');await screenshot('acceptance');
    await nav('Q&A');await ask('FX-81');assert.equal(await page.locator('#confidence').textContent(),'Found');
    await ask('Where is the golden board kept after verification?');assert.equal(await page.locator('#confidence').textContent(),'Possibly relevant');
    await focus('.confidence');await screenshot('qa');
    await page.locator('.context summary').first().click();assert.ok(await page.locator('.context[open] p').count());
    await btn('Add a synonym').click();await english();await page.locator('button.close').click();
    await ask('What is QZX?');assert.equal(await page.locator('#confidence').textContent(),'Not found');
    await nav('Acceptance');await page.locator('#set-select').selectOption('dev');
    const failed=page.locator('.failure').filter({hasText:'bid expiry'});
    await failed.getByRole('button').click();await page.locator('#syn-terms').fill('bid\noffer');await btn('Save synonyms').click();await closed();
    await btn('Run again').click();await page.waitForSelector('#changes li');assert.match(await page.locator('#changes').innerText(),/bid expiry/);
    await nav('Glossary');const group=page.locator('.syn-row').first();
    await group.getByRole('button',{name:'Edit'}).click();await page.locator('#syn-terms').fill('bid\noffer\nproposal');
    await btn('Save synonyms').click();await closed();
    const downloading=page.waitForEvent('download');await btn('Export CSV').click();
    const csv=await readFile(await (await downloading).path());
    await group.getByRole('button',{name:'Delete'}).click();await group.waitFor({state:'hidden'});
    await btn('Import CSV').click();await page.locator('#syn-file').setInputFiles({name:'terms.csv',mimeType:'text/csv',buffer:csv});await closed();
    assert.match(await group.innerText(),/proposal/);
    await group.getByRole('button',{name:'Delete'}).click();await group.waitFor({state:'hidden'});
    await btn('Load sample glossary').click();await page.waitForFunction(()=>document.querySelectorAll('.syn-row').length===16);
    await page.waitForFunction(()=>!document.querySelector('#notice').textContent);
    await screenshot('glossary');await nav('Acceptance');await btn('Run again').click();
    await page.waitForFunction(()=>!document.querySelector('main').innerText.includes('The glossary has changed.'));
    const revised=(await stored()).report;assert.equal(revised.active,'on');await verify(page,revised);
    await focus('#comparison');await screenshot('comparison');
    await page.locator('#threshold').fill('100');await page.locator('#threshold').press('Tab');
    await page.getByText('Improve the sources and wording',{exact:true}).waitFor();
    await btn('Export acceptance report').click();await page.waitForSelector('.print-report');await verify(page,revised);await screenshot('report');
    await btn('Print or save PDF').click();const pdf=await page.pdf({preferCSSPageSize:true});
    const printed=await page.evaluate(async bytes=>{const {readDocument}=await import('./en/files.mjs');return (await readDocument(new File([Uint8Array.from(bytes)],'report.pdf'))).text;},Array.from(pdf));
    for(const s of ['Development set','Held-out set','Decision card','False assurances'])assert.ok(printed.replace(/\s+/g,' ').includes(s),s);
    await nav('Documents');await btn('Add document').click();await english();
    await page.locator('#paste-name').fill('Shift notes.txt');await page.locator('#paste-text').fill('Inspect the QX-904 fixture clamp.');
    await btn('Add to index').click();await closed();await nav('Q&A');await ask('QX-904');assert.equal(await page.locator('.result-head b').first().innerText(),'Shift notes.txt');
    const docx=Buffer.from(await page.evaluate(async()=>{const z=new JSZip();z.file('word/document.xml','<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Orange washer WH-630</w:t></w:r></w:p></w:body></w:document>');return [...await z.generateAsync({type:'uint8array'})];}));
    const files=[['Word.docx',docx,'WH-630'],['Text.txt','Pine AL-675','AL-675'],['Notes.md','Log MK-612','MK-612'],['Table.csv','Area,Code\nStores,TT-677','TT-677'],['Page.html','<p>HT-612</p><img src="/never-load">','HT-612'],['Report.pdf',pdf,'']];
    await nav('Documents');await btn('Add document').click();
    await page.locator('#files').setInputFiles(files.map(([name,body])=>({name,buffer:Buffer.from(body),mimeType:'application/octet-stream'})));await closed();
    await nav('Q&A');for(const [name,,q] of files.filter(r=>r[2])){await ask(q);assert.equal(await page.locator('.result-head b').first().innerText(),name);}
    await nav('Documents');await page.locator('#drop').evaluate(el=>{const dt=new DataTransfer();dt.items.add(new File(['Test tray TU-960'],'Drop.txt'));el.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));});
    await page.waitForFunction(()=>document.querySelector('#notice').textContent==='Indexed 1 documents.');
    await page.locator('#filter').fill('Drop.txt');await btn('Remove Drop.txt').click();await btn('Confirm removal').click();await closed();
    await nav('Acceptance');await btn('Add question').click();await page.locator('#case-q').fill('Check temp parts?');await btn('Save question').click();await closed();
    const own=page.locator('.case-row').filter({hasText:'Check temp parts?'});
    await own.getByRole('button').click();await page.locator('#case-key').fill('');await btn('Save question').click();await closed();
    const dl=page.waitForEvent('download');await btn('Export CSV').click();const rows=await readFile(await (await dl).path());
    assert.ok(rows.toString().includes('Expected keyword'));await own.getByRole('button').click();await btn('Delete question').click();await closed();
    await btn('Import CSV').click();await page.locator('#case-file').setInputFiles({name:'cases.csv',mimeType:'text/csv',buffer:rows});await closed();await own.waitFor();
    await nav('Costs');await page.locator('[data-cost="months"]').fill('2');await page.locator('[data-cost="months"]').press('Tab');assert.equal(await page.locator('[data-total="0"]').innerText(),'NT$ 125,400');await english();
    await nav('Help');await english();await btn('Toggle light or dark theme').click();
    const before=await stored();assert.equal(requests.length,0,requests.join(' '));assert.deepEqual(server.logs.slice(firstRequests),[]);
    await ctx.setOffline(true);await page.reload();await ready();assert.equal((await stored()).revision,before.revision);
    await nav('Q&A');await ask('QX-904');assert.equal(await page.locator('.result-head b').first().innerText(),'Shift notes.txt');
    await nav('Acceptance');await btn('Run acceptance').click();await page.waitForSelector('#comparison');
    assert.deepEqual(server.logs.slice(firstRequests),[]);assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
    await page.locator('#language').selectOption('zh');await page.getByText('離線就緒',{exact:true}).waitFor();
    await page.goto(server.url);await page.getByText('離線就緒',{exact:true}).waitFor();
    await page.goto(server.url+'?lang=en');await ready();await english();
    assert.ok((await stored()).names.includes('Shift notes.txt'));
    await page.goto(server.url+'?lang=zh');await page.getByText('離線就緒',{exact:true}).waitFor();
    assert.deepEqual(server.logs.slice(firstRequests),[]);assert.deepEqual(errors,[]);
    assert.ok(Math.max(...measurements.map(m=>m.maxMs))<200);
    return {viewport:[width,height],browser:browser.version(),docs:31,chunks:index.rows.length,indexBytes:initial.bytes,indexMs:initial.ms,measurements,requestsAfterLoad:0,consoleErrors:0,offlineReload:true,offlineServerRequests:0,printedPdfBytes:pdf.length};
  }finally{await browser.close();}
}
try{
  const results=[];
  for(const args of [[1440,900,'desktop'],[390,844,'mobile']]){results.push(await run(...args));console.log('English acceptance passed at '+args[0]+' × '+args[1]);}
  await writeFile(resolve(root,'tests/english-results.json'),JSON.stringify(results,null,2)+'\n');
}finally{server.close();}
