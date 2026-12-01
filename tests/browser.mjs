// Run from the project root. A local Playwright installation and Chrome are sufficient.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildIndex,evaluate,median,isFailure} from '../src/engine.mjs';
import {sampleCases,sampleDocs} from '../src/sample.mjs';
import {heldoutCases} from '../src/heldout.mjs';
import {setNames} from '../src/assessment.mjs';
import {heldoutV2} from '../src/heldout-v2.mjs';
import {sampleGlossary} from '../src/glossary.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const root=fileURLToPath(new URL('../',import.meta.url)),dist=resolve(root,'dist');
const index=buildIndex(sampleDocs);
const expected={};
for(const [key,cases] of Object.entries({dev:sampleCases,held:heldoutCases,held2:heldoutV2})){
  assert.ok(cases.length>0,key);
  expected[key]={};
  for(const [config,terms] of Object.entries({off:[],on:sampleGlossary})){
    expected[key][config]=Object.fromEntries(['hybrid','bm25','ngram'].map(m=>[m,evaluate(index,cases,m,terms)]));
  }
}
const percent=value=>(value*100).toLocaleString('zh-TW',{maximumFractionDigits:2})+'%';
async function checkTables(page,report){
  const measurements=[];
  for(const [key,pair] of Object.entries(expected))for(const [config,modes] of Object.entries(pair))for(const [mode,want] of Object.entries(modes)){
    const row=report.sets[key][config][mode],results=row.results;
    assert.deepEqual(results.map(r=>r.rank),want.results.map(r=>r.rank),[key,config,mode].join('/'));
    const tableRow=page.locator('tr[data-set="'+key+'"][data-config="'+config+'"][data-mode="'+mode+'"]');
    const times=results.map(r=>r.ms),middle=median(times),maxMs=Math.max(...times);
    assert.deepEqual(results.map(r=>r.level),want.results.map(r=>r.level));
    const known=want.labels.answerable, unknown=want.labels.unknown;
    assert.match(await tableRow.locator('xpath=ancestor::section[1]').locator('.panel-head small').textContent(),new RegExp('有答案 '+want.answerable+' 題／無答案 '+want.unknown+' 題'));
    const cells=await tableRow.locator('td').allTextContents();
    assert.deepEqual(cells,[percent(want.top1),percent(want.top3),want.mrr.toFixed(4),[known.found,known.possible,known.none].join('／'),[unknown.none,unknown.possible,unknown.found].join('／'),String(want.refused),String(want.falseAnswers),middle.toFixed(2)+' ms']);
    assert.ok(maxMs<200);
    measurements.push({set:key,glossary:config,mode,n:results.length,answerable:want.answerable,unknown:want.unknown,labels:want.labels,top1:want.top1,top3:want.top3,mrr:want.mrr,refused:want.refused,falseAnswers:want.falseAnswers,medianMs:middle,maxMs});
  }
  return measurements;
}
const logs=[];
const server=createServer(async(req,res)=>{
  logs.push(req.url);
  const url=new URL(req.url,'http://localhost'), name=decodeURIComponent(url.pathname.slice('/shiyanku/'.length))||'index.html';
  const path=resolve(dist,name);
  if(!url.pathname.startsWith('/shiyanku/')||!path.startsWith(dist+sep)){res.writeHead(404).end();return;}
  try{
    const data=await readFile(path);
    res.writeHead(200,{'content-type':({'.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.html':'text/html'})[extname(path)]||'text/plain'}).end(data);
  }catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url='http://127.0.0.1:'+server.address().port+'/shiyanku/';
const out=resolve(root,'.work/zh-acceptance');await mkdir(out,{recursive:true});
function basicPDF(text) {
  const stream='BT /F1 12 Tf 20 100 Td ('+text+') Tj ET';
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 250 150] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream'];
  let pdf='%PDF-1.4\n'; const offsets=[0];
  objects.forEach((s,i)=>{offsets.push(pdf.length);pdf+=(i+1)+' 0 obj\n'+s+'\nendobj\n';});
  const offset=pdf.length;pdf+='xref\n0 6\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+offset+'\n%%EOF';
  return Buffer.from(pdf);
}
async function browserRun(width,height,label) {
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined,
    args:process.env.CHROME_SINGLE_PROCESS==='1'?['--single-process','--no-zygote','--disable-gpu']:[]});
  try {
    const ctx=await browser.newContext({viewport:{width,height},deviceScaleFactor:1,locale:'zh-TW',colorScheme:'light',acceptDownloads:true});
    const page=await ctx.newPage();page.setDefaultTimeout(10000);
    const errors=[],requests=[],external=[];
    page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
    ctx.on('request',r=>{requests.push(r.url());if(!r.url().startsWith(url)&&!r.url().startsWith('blob:')&&!r.url().startsWith('data:'))external.push(r.url());});
    const btn=name=>page.getByRole('button',{name,exact:true});
    const nav=name=>page.getByRole('navigation').getByRole('link',{name,exact:true}).click();
    const screen=async name=>{
      await page.evaluate(()=>document.fonts.ready);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'頁面水平溢出：'+name);
      await page.screenshot({path:resolve(out,label+'-'+name+'.png')});
    };
    const visible=async selector=>page.locator(selector).first().waitFor();
    const stored=()=>page.evaluate(async()=>{
      const {restore}=await import('./store.mjs');
      const s=await restore();
      return {ms:s.ms,bytes:s.bytes,rows:s.index.rows.length,docs:s.docs.length,report:s.report,glossary:s.glossary,revision:s.revision};
    });
    try {
      await page.goto(url);
      await page.getByText('離線就緒',{exact:true}).waitFor();
      await page.evaluate(()=>document.fonts.ready);
      const firstRequests=logs.length;requests.length=0;
      await btn('載入示範公司').click();
      await btn('試問板材規格').waitFor();
      const initial=await stored();assert.equal(initial.docs,sampleDocs.length);assert.equal(initial.rows,index.rows.length);assert.deepEqual(initial.glossary,[]);assert.ok(initial.ms<2000);
      await page.waitForFunction(()=>!document.querySelector('#notice').textContent);
      await screen('documents');
      await btn('執行驗收').click();await visible('#comparison');await nav('文件');
      await btn('試問板材規格').click();
      const query=async q=>{
        await page.locator('#question').fill(q);await btn('查詢').click();
      };
      for(const i of [1,8,18]) {
        if(i!==1)await query(sampleCases[i].q);
        assert.match(await page.locator('.passage').first().innerText(),new RegExp(sampleCases[i].source.replaceAll('.','\\.')));
        assert.ok(await page.locator('.passage mark').count()>0);
        if(i===1)await screen('qa');
      }
      await query('FR-4');assert.equal(await page.locator('#confidence').textContent(),'找到');
      await query('濕敏元件拆封超過時間怎麼辦');
      const context=page.locator('.passage').first().locator('.context');
      assert.equal(await context.getAttribute('open'),null);
      await context.locator('summary').click();assert.match(await context.innerText(),/隔離架.*烘烤/);
      const onboarding='新來的同事第一天要去哪裡報到';
      await query(onboarding);
      assert.equal(await page.locator('#question').inputValue(),onboarding);
      assert.equal(await page.locator('#confidence').textContent(),'可能相關');
      assert.match(await page.locator('.passage').first().innerText(),/HR-24/);
      await screen('confidence');
      await btn('加入同義詞').click();await page.locator('#syn-terms').fill('到職日\n報到');
      await btn('儲存同義詞').click();await page.locator('dialog').waitFor({state:'hidden'});
      assert.equal(await page.locator('#question').inputValue(),onboarding);
      await nav('同義詞表');await btn('刪除').click();await page.locator('.syn-row').waitFor({state:'hidden'});
      await nav('問答');await query('ζζζζ');await page.getByText('找不到',{exact:true}).waitFor();assert.equal(await page.locator('.passage').count(),0);
      await nav('文件');await btn('執行驗收').click();await visible('#comparison');
      const report=(await stored()).report;
      const measurements=await checkTables(page,report);
      assert.equal(await page.locator('.failure').count(),expected.dev.off.hybrid.results.filter(isFailure).length);
      await page.locator('#set-select').selectOption('held');
      await page.locator('#failure-config').selectOption('on');
      await page.locator('#failure-mode').selectOption('ngram');
      assert.equal(await page.locator('.failure').count(),expected.held.on.ngram.results.filter(isFailure).length);
      await page.locator('#set-select').selectOption('dev');
      await page.locator('#failure-mode').selectOption('hybrid');
      await screen('acceptance');
      await page.locator('#threshold').fill('100');await page.locator('#threshold').press('Tab');
      await page.getByText('先改善資料與問法',{exact:true}).waitFor();
      await page.evaluate(()=>window.scrollTo(0,document.querySelector('#decision').getBoundingClientRect().top+scrollY-18));
      await screen('decision');
      const target=page.locator('.failure').filter({hasText:'How long is the quotation valid?'});
      await target.getByRole('button',{name:'新增同義詞'}).click();
      await page.locator('#syn-terms').fill('quotation\n報價');await btn('儲存同義詞').click();
      await page.locator('dialog').waitFor({state:'hidden'});
      await btn('重新驗收').click();await page.waitForFunction(()=>document.querySelector('#changes li'));
      assert.ok((await stored()).report.changes.dev.flips.some(r=>r.q===sampleCases[30].q&&r.after>0));
      await nav('同義詞表');
      const group=page.locator('.syn-row').first();
      await group.getByRole('button',{name:'編輯'}).click();
      await page.locator('#syn-terms').fill('quotation\n報價\nquote');await btn('儲存同義詞').click();
      await page.locator('dialog').waitFor({state:'hidden'});
      const saved=page.waitForEvent('download');await btn('匯出 CSV').click();
      const termsCSV=await readFile(await (await saved).path());
      assert.ok(termsCSV.toString().includes('quote'));
      await group.getByRole('button',{name:'刪除'}).click();await group.waitFor({state:'hidden'});
      await btn('匯入 CSV').click();await page.locator('#syn-file').setInputFiles({name:'詞表.csv',mimeType:'text/csv',buffer:termsCSV});
      await page.locator('dialog').waitFor({state:'hidden'});assert.equal(await group.locator('b').innerText(),'quotation ＝ 報價 ＝ quote');
      await btn('載入示範同義詞表').click();await page.waitForFunction(()=>document.querySelectorAll('.syn-row').length===16);
      await page.waitForFunction(()=>!document.querySelector('#notice').textContent);await screen('glossary');
      await nav('驗收');const previous=(await stored()).report;
      await btn('重新驗收').click();
      await page.waitForFunction(text=>document.querySelector('.result-stats')?.innerText.includes(text),percent(expected.dev.on.hybrid.top3));
      const revised=(await stored()).report;assert.equal(revised.active,'on');
      assert.equal(revised.changes.dev.before,previous.sets.dev.on.hybrid.top3);
      assert.equal(revised.changes.dev.after,revised.sets.dev.on.hybrid.top3);
      assert.ok(revised.changes.dev.flips.length>0);
      await checkTables(page,revised);
      await page.evaluate(()=>window.scrollTo(0,document.querySelector('#changes').getBoundingClientRect().top+scrollY-18));
      await screen('comparison');
      await btn('匯出驗收報告').click();await visible('.print-report');
      await checkTables(page,revised);
      const printText=await page.locator('.print-report').innerText();
      for(const str of ['驗收日期','31 份文件','156 段','100%',...Object.keys(expected).map(k=>setNames[k]+'失敗明細')])assert.ok(printText.includes(str));
      await screen('report');
      await btn('列印或另存 PDF').click();
      const pdf=await page.pdf({preferCSSPageSize:true});
      assert.equal(pdf.subarray(0,5).toString(),'%PDF-');assert.ok(pdf.length>10000);
      const printed=await page.evaluate(async bytes=>{
        const {readDocument}=await import('./files.mjs');
        const file=new File([Uint8Array.from(bytes)],'輸出.pdf',{type:'application/pdf'});
        return (await readDocument(file)).text.replace(/\s/g,'');
      },Array.from(pdf));
      const printTextKey=s=>s.normalize('NFKC').replace(/\s/g,'');
      const normalizedPrint=printTextKey(printed);
      for(const title of [...Object.keys(expected).map(k=>setNames[k]+'比較'),'驗收日期'])assert.ok(normalizedPrint.includes(printTextKey(title)),title);
      for(const pair of Object.values(revised.sets))for(const failure of pair.on.hybrid.results.filter(isFailure))
        assert.ok(normalizedPrint.includes(printTextKey(failure.q)),failure.q);
      await nav('問答');await query('How long is the quotation valid?');
      assert.match(await page.locator('.passage').first().innerText(),/已套用同義詞：.*報價/);
      await nav('文件');await btn('新增文件').click();
      await page.locator('#paste-name').fill('驗收貼文.txt');await page.locator('#paste-text').fill('藍鵲封條專用編號是 SKY-981。');
      await btn('加入索引').click();await page.locator('dialog').waitFor({state:'hidden'});
      await nav('問答');await query('藍鵲封條 SKY-981');assert.equal(await page.locator('.result-head b').first().textContent(),'驗收貼文.txt');
      // Import each advertised format through the picker. Embedded HTML resources must stay inert.
      const docx=Buffer.from(await page.evaluate(async()=>{const zip=new JSZip();zip.file('word/document.xml','<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>銀杏石英 QZ-933</w:t></w:r></w:p></w:body></w:document>');return Array.from(await zip.generateAsync({type:'uint8array'}));}));
      const files=[
        ['匯入.pdf',basicPDF('CALIBRATION ZX-4421'),'ZX-4421'],['匯入.docx',docx,'QZ-933'],
        ['匯入.html',Buffer.from('<p>鯨尾代碼 WH-88</p><img src="/should-never-load"><script>throw Error()</script>'),'WH-88'],
        ['匯入.md',Buffer.from('# 暖機代碼 HEAT-111'),'HEAT-111'],['匯入.csv',Buffer.from('庫別,貨架\n北區,NZONE-44'),'NZONE-44'],
        ['匯入.txt',Buffer.from('星雲識別 NEB-789'),'NEB-789']
      ];
      await nav('文件');await btn('新增文件').click();
      await page.locator('#files').setInputFiles(files.map(([name,buffer])=>({name,buffer,mimeType:'application/octet-stream'})));
      await page.locator('dialog').waitFor({state:'hidden'});
      await nav('問答');
      for(const [name,,q] of files){await query(q);assert.equal(await page.locator('.result-head b').first().textContent(),name);}
      await nav('文件');
      await page.locator('#drop').evaluate(el=>{
        const dataTransfer=new DataTransfer();dataTransfer.items.add(new File(['岩芯封裝 RC-771'],'拖放.txt',{type:'text/plain'}));
        el.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer}));
      });
      await page.waitForFunction(()=>document.querySelector('#notice')?.textContent==='已建立 1 份文件的索引。');
      await page.locator('#filter').fill('拖放');await page.getByRole('button',{name:'拖放.txt',exact:true}).waitFor();
      await page.getByRole('button',{name:'移除 拖放.txt',exact:true}).click();await btn('確認移除').click();
      await page.locator('dialog').waitFor({state:'hidden'});assert.equal((await stored()).docs,sampleDocs.length+7);
      await nav('驗收');await btn('新增題目').click();
      await page.locator('#case-q').fill('臨時查核題');await btn('儲存題目').click();
      await page.locator('dialog').waitFor({state:'hidden'});
      const created=page.locator('.case-row').filter({hasText:'臨時查核題'});
      await created.getByRole('button',{name:'編輯'}).click();await page.locator('#case-q').fill('修訂查核題');
      await btn('儲存題目').click();await page.locator('dialog').waitFor({state:'hidden'});
      const downloadPromise=page.waitForEvent('download');await btn('匯出 CSV').click();
      const download=await downloadPromise,csv=await readFile(await download.path());
      assert.ok(csv.toString().includes('修訂查核題'));
      await page.locator('.case-row').filter({hasText:'修訂查核題'}).getByRole('button',{name:'編輯'}).click();
      await btn('刪除題目').click();await page.locator('dialog').waitFor({state:'hidden'});
      assert.equal(await page.locator('.case-row').count(),40);
      await btn('匯入 CSV').click();await page.locator('#case-file').setInputFiles({name:'題目.csv',mimeType:'text/csv',buffer:csv});
      await page.locator('dialog').waitFor({state:'hidden'});assert.equal(await page.locator('.case-row').count(),41);
      await nav('成本試算');await page.locator('[data-cost="months"]').fill('2');await page.locator('[data-cost="months"]').press('Tab');
      assert.equal(await page.locator('[data-total="0"]').textContent(),'NT$ 125,400');
      await nav('說明');await btn('切換深淺色').click();assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
      assert.equal(requests.length,0,'載入後出現請求 '+requests.join(' '));assert.equal(logs.length,firstRequests);
      const requestsBeforeReload=requests.length,beforeReload=(await stored()).revision;
      await ctx.setOffline(true);await page.reload();await page.getByText('離線就緒',{exact:true}).waitFor();
      assert.equal((await stored()).revision,beforeReload);assert.equal((await stored()).glossary.length,sampleGlossary.length);
      await nav('問答');await query('藍鵲封條 SKY-981');assert.equal(await page.locator('.result-head b').first().textContent(),'驗收貼文.txt');
      await nav('文件');await btn('新增文件').click();
      await page.locator('#files').setInputFiles({name:'離線.pdf',mimeType:'application/pdf',buffer:basicPDF('OFFLINE-BATCH-59')});
      await page.locator('dialog').waitFor({state:'hidden'});await nav('問答');await query('OFFLINE-BATCH-59');
      assert.equal(await page.locator('.result-head b').first().textContent(),'離線.pdf');
      await nav('驗收');await btn('執行驗收').click();await visible('#comparison');
      assert.equal(logs.length,firstRequests,'離線重載仍連到伺服器');
      assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
      return {viewport:[width,height],browser:browser.version(),docs:initial.docs,chunks:initial.rows,indexBytes:initial.bytes,indexMs:initial.ms,
        measurements,requestsAfterLoad:requestsBeforeReload,externalRequests:external.length,consoleErrors:errors.length,offlineReload:true,printedPdfBytes:pdf.length,
        offlineServerRequests:logs.length-firstRequests};
    }catch(e){
      console.error('瀏覽器狀態',page.url(),(await page.locator('body').innerText().catch(()=>'' )).slice(-2200),errors);
      throw e;
    }
  }finally{await browser.close();}
}
try{
  const results=[];
  for(const [w,h,name] of [[1440,900,'desktop'],[390,844,'mobile']]){
    const result=await browserRun(w,h,name);console.log(JSON.stringify(result));results.push(result);
  }
  const accepted=JSON.parse(await readFile(resolve(root,'tests/browser-results.json'),'utf8'));
  for(const [i,run] of results.entries()){
    const metrics=rows=>rows.map(({medianMs,maxMs,...quality})=>quality);
    assert.deepEqual(metrics(run.measurements),metrics(accepted[i].measurements),'Chinese ranking or confidence changed');
  }
  await writeFile(resolve(out,'browser-results.json'),JSON.stringify(results,null,2)+'\n');
}finally{server.close();}
