import {buildIndex, indexBytes, retrieve, contextWindow, confidence, isFailure, fold, tokens, grams} from './engine.mjs';
import {sampleDocs,sampleCases} from './sample.mjs';
import {heldoutCases} from './heldout.mjs';
import {heldoutV2} from './heldout-v2.mjs';
import {sampleGlossary,normalizeTerm,validateGlossary,parseGlossaryCSV,glossaryCSV} from './glossary.mjs';
import {assess,modeNames,setNames} from './assessment.mjs';
import {exportCases,importCases} from './csv.mjs';
import {readDocument} from './files.mjs';
import {restore,persist} from './store.mjs';
import {drawBoard} from './board.mjs';

const $ = s=>document.querySelector(s);
const esc = v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = n=>n.toLocaleString('zh-TW',{maximumFractionDigits:2});
const pct = n=>fmt(n*100)+'%';
const money=n=>'NT$ '+fmt(Math.round(n));
const modes=modeNames;
const routes={docs:'文件工作臺',ask:'段落問答',test:'檢索驗收',glossary:'同義詞表',report:'驗收報告',cost:'成本試算',help:'使用說明'};
const route=()=>Object.hasOwn(routes,location.hash.slice(1))?location.hash.slice(1):'docs';
const jump=r=>{if(route()===r) render(); else location.hash=r;};
const main=$('main'), dialog=$('#dialog');
const defaults={months:12,gpu:120000,power:700,maint:2000,input:10,output:3,inRate:50,outRate:200,setup:0,local:100};
let state={docs:[],cases:[],held:[],held2:[],glossary:[],demoLoaded:false,index:buildIndex([]),bytes:0,ms:0,revision:0,threshold:80,report:null,cost:{...defaults}};
let query='',method='hybrid',answer=null,elapsed=0,filter='',page=0;
let selectedSet='dev',failureMode='hybrid',failureConfig=null;
let operations=Promise.resolve(),noticeTimer;
const icon=(kind)=>'<i aria-hidden="true" class="ico '+kind+'"></i>';
function note(msg) {
  if(dialog.open) {
    const feedback=dialog.querySelector('.dialog-feedback');
    if(feedback){feedback.textContent=msg;return;}
  }
  clearTimeout(noticeTimer);
  $('#notice').textContent=msg;
  noticeTimer=setTimeout(()=>$('#notice').textContent='',6500);
}
async function save(patch) {
  const next={...state,...patch};
  next.revision=await persist(next);
  state=next;
}
async function setDocs(docs,extra={}) {
  const t=performance.now(),index=buildIndex(docs),ms=performance.now()-t;
  await save({docs,index,ms,bytes:indexBytes(index),report:null,...extra});
  answer=null; page=0;
}
function heading(sub,action='') {
  return '<div class="heading"><div><h1>'+routes[route()]+'</h1><p>'+sub+'</p></div>'+action+'</div>';
}
const addBtn='<button class="primary" data-action="add">'+icon('plus')+'新增文件</button>';
function docsView() {
  const demo=state.docs.some(d=>d.demo);
  return heading('管理用來回答問題的公司文件。',addBtn)+
  '<section class="hero"><div class="hero-copy"><span class="sample-label">虛構示範資料</span><h2>澄嶼電子組裝廠</h2><p>載入示範公司 → 執行驗收。用 31 份文件與三組題庫，查看每個問題能找回哪一段。</p>'+
  (demo?'<div class="actions"><button class="on-dark" data-action="run">執行驗收</button><button class="outline-light" data-action="example">試問板材規格</button></div>':
  '<button class="on-dark" data-action="demo">'+icon('stack')+'載入示範公司</button>')+
  '</div><div class="board"><canvas width="520" height="240" aria-label="澄嶼電子的電路板示意圖" role="img"></canvas></div></section>'+
  '<section class="metrics" aria-label="索引統計">'+
  stat('已索引文件',state.docs.length,'份')+stat('可檢索段落',state.index.rows.length,'段')+
  stat('索引大小',fmt(state.bytes/1024),'KiB')+stat('建立索引耗時',fmt(state.ms),'ms')+'</section>'+
  '<section class="panel"><div class="panel-head"><h2>文件清單</h2><label class="search-filter">'+icon('glass')+'<input id="filter" placeholder="篩選文件名稱" aria-label="篩選文件名稱" value="'+esc(filter)+'"></label></div><div id="doc-list">'+docList()+'</div></section>'+
  '<div id="drop" class="drop" tabindex="0" role="button" data-action="add">'+icon('plus')+'將文件拖曳到這裡，或選擇檔案與貼上文字</div>';
}
function stat(label,value,unit='') {return '<div class="stat"><span>'+label+'</span><strong>'+value+'<small>'+unit+'</small></strong></div>';}
function docList() {
  const list=state.docs.filter(d=>fold(d.name).includes(fold(filter)));
  if(!list.length)return '<div class="empty"><b>'+(state.docs.length?'沒有符合的文件':'尚未加入文件')+'</b><p>'+(state.docs.length?'試試其他檔名。':'載入示範公司，或新增自己的第一份文件。')+'</p></div>';
  const size=6, pages=Math.ceil(list.length/size);
  page=Math.max(0,Math.min(page,pages-1));
  return '<table class="docs"><thead><tr><th>來源文件</th><th>分類</th><th>段落</th><th><span class="sr">操作</span></th></tr></thead><tbody>'+
    list.slice(page*size,(page+1)*size).map(d=>'<tr><td><button class="filelink" data-action="view" data-id="'+state.docs.indexOf(d)+'">'+icon('file')+esc(d.name)+'</button>'+(d.demo?'<small class="origin">虛構示範資料</small>':'')+'</td><td>'+esc(d.group)+'</td><td>'+state.index.rows.filter(r=>r.name===d.name).length+'</td><td><button class="quiet" data-action="remove" data-id="'+state.docs.indexOf(d)+'" aria-label="移除 '+esc(d.name)+'">移除</button></td></tr>').join('')+
    '</tbody></table><div class="pager"><span>共 '+list.length+' 份文件</span><div><button data-action="prev" '+(!page?'disabled':'')+' aria-label="上一頁">‹</button> '+(page+1)+' / '+pages+' <button data-action="next" '+(page+1===pages?'disabled':'')+' aria-label="下一頁">›</button></div></div>';
}
function highlight(text,q) {
  const needles=new Set([...tokens(q),...grams(q)]);
  let norm='', offsets=[], pos=0;
  for(const c of text) {
    const chars=fold(c);
    for(let i=0;i<chars.length;i++)offsets.push([pos,pos+c.length]);
    norm+=chars;pos+=c.length;
  }
  const spans=[];
  for(const word of needles){
    for(let i=norm.indexOf(word);i>=0;i=norm.indexOf(word,i+1))spans.push([offsets[i][0],offsets[i+word.length-1][1]]);
  }
  spans.sort((a,b)=>a[0]-b[0]||b[1]-a[1]);
  const merged=[];
  for(const s of spans) {
    const last=merged.at(-1);
    if(last && s[0]<=last[1])last[1]=Math.max(last[1],s[1]);else merged.push(s);
  }
  let result='',end=0;
  for(const [from,to] of merged){result+=esc(text.slice(end,from))+'<mark>'+esc(text.slice(from,to))+'</mark>';end=to;}
  return result+esc(text.slice(end));
}
const loc=h=>h.start===h.end?'第 '+h.start+' 行':'第 '+h.start+'–'+h.end+' 行';
function searchNow(q,m) {
  query=q;method=m;
  const t=performance.now();answer=retrieve(state.index,query,method,state.glossary);elapsed=performance.now()-t;
}
function passage(h,i){
  const context=contextWindow(state.index,h.id);
  const aliases=h.applied.map(a=>esc(a.from)+' → '+esc(a.to)).join('、');
  return '<article class="passage"><div class="result-head"><span class="rank">'+(i+1)+'</span><b>'+esc(h.name)+'</b><span>'+loc(h)+'</span></div>'+
    (h.header?'<small>欄位　'+esc(h.header)+'</small>':'')+'<p>'+highlight(h.text,[query,...h.applied.map(a=>a.to)].join(' '))+'</p>'+
    '<div class="score">'+(state.docs.find(d=>d.name===h.name)?.demo?'虛構示範資料 · ':'')+'內容涵蓋 '+pct(h.coverage)+' · 檢索分數 '+h.score.toFixed(3)+
    (method==='hybrid'?'（BM25 '+h.bm.toFixed(3)+' × 55% ＋ 字元 '+h.ng.toFixed(3)+' × 45%）':'')+
    (h.rangeMatches?' · 符合數量級距':'')+'</div>'+(aliases?'<small>已套用同義詞：'+aliases+'</small>':'')+
    (context.length?'<details class="context"><summary>前後文</summary>'+context.map(r=>'<p><small>'+loc(r)+'</small>　'+esc(r.text)+'</p>').join('')+'</details>':'')+'</article>';
}
const levelNames={found:'找到',possible:'可能相關',none:'找不到'};
const levelNotes={found:'首段涵蓋過半內容詞。請核對下方原文。',possible:'只有部分文字相符，請先閱讀段落，確認內容足以回答問題。',none:'內容詞及其檢索特徵都沒有比對到段落。'};
function askView() {
  const level=answer&&confidence(answer);
  const examples=state.docs.some(d=>d.demo)?'<div class="examples"><span>示範提問</span>'+[1,8,18].map(i=>'<button type="button" data-action="try" data-id="'+i+'">'+esc(sampleCases[i].q)+'</button>').join('')+'</div>':'';
  return heading('本工具找出答案所在的段落，不會自己編寫答案。')+
  '<form id="ask-form" class="panel form-panel"><label for="question">想從文件裡查什麼？</label><div class="question-line"><input id="question" required value="'+esc(query)+'" placeholder="輸入問題、料號或關鍵字"><button class="primary">'+icon('glass')+'查詢</button></div><label class="inline">檢索方式 <select id="method">'+Object.entries(modes).map(([v,l])=>'<option value="'+v+'" '+(method===v?'selected':'')+'>'+l+'</option>').join('')+'</select></label>'+examples+'</form>'+
  (answer===null?'':'<section class="test-intro confidence"><div><h2 id="confidence">'+levelNames[level]+'</h2><p>'+levelNotes[level]+'</p></div>'+
    (level==='possible'?'<button data-action="ask-syn">加入同義詞</button>':'')+'</section>'+
    (answer.length?'<div class="section-title"><h2>檢索結果</h2><span>'+answer.length+' 段 · '+fmt(elapsed)+' ms</span></div>'+answer.map(passage).join(''):''));
}
function diagnosis(r){
  if(!r.source)return '無答案題誤收';
  if(!state.docs.some(d=>d.name===r.source))return '缺少來源文件';
  if(r.source.toLowerCase().endsWith('.csv'))return '表格查找';
  if(r.hits.some(h=>h.name===r.source))return '關鍵字未命中';
  return '用詞或排序落差';
}
const fixes={'無答案題誤收':'先檢查相似段落是否真的含有答案','缺少來源文件':'先補入標註的來源文件','表格查找':'先將表頭與數值整理在同一列','關鍵字未命中':'先核對關鍵字與段落切分','用詞或排序落差':'先比對提問用詞與原文'};
const options=(values,current)=>Object.entries(values).map(([v,label])=>'<option value="'+esc(v)+'" '+(current===v?'selected':'')+'>'+esc(label)+'</option>').join('');
function synDialog(id=-1,failure=null){
  const context=failure?'<p>'+esc(failure.q)+'</p>'+('source' in failure?'<small>預期　'+esc(failure.source||'找不到')+' '+esc(failure.keyword)+'</small>':''):'';
  openDialog(id<0?'新增同義詞':'編輯同義詞',context+'<form id="syn-form" data-id="'+id+'" class="form"><label>同組詞彙（每行一個，至少兩個）<textarea id="syn-terms" rows="5" required>'+esc((state.glossary[id]||[]).join('\n'))+'</textarea></label><button class="primary">儲存同義詞</button></form>');
}
async function changeGlossary(groups){
  await save({glossary:validateGlossary(groups)});
  if(route()==='ask'&&answer)searchNow(query,method);else answer=null;
  if(dialog.open)dialog.close();
  render();
}
const loadGlossary='<button data-action="sample-glossary">載入示範同義詞表</button>';
function glossaryView(){
  return heading('把同事常用的說法放在同一組，查詢時可雙向比對。','<button class="primary" data-action="new-syn">新增同義詞</button>')+
    '<section class="test-intro"><div><h2>澄嶼電子同義詞表</h2><p>虛構示範資料 · '+sampleGlossary.length+' 組。載入時會和本機同義詞合併。</p></div>'+loadGlossary+'</section>'+
    '<section class="panel"><div class="panel-head"><h2>本機詞表 · '+state.glossary.length+' 組</h2><div class="actions wrap"><button data-action="import-syn">匯入 CSV</button><button data-action="export-syn">匯出 CSV</button></div></div>'+
    (state.glossary.length?state.glossary.map((g,i)=>'<div class="syn-row"><b>'+g.map(esc).join(' ＝ ')+'</b><div><button data-action="edit-syn" data-id="'+i+'">編輯</button> <button data-action="delete-syn" data-id="'+i+'">刪除</button></div></div>').join(''):'<p class="inset">還沒有同義詞。可先驗收，再從失敗題目新增詞彙。</p>')+'</section>';
}
function decision(key,print=false){
  const report=state.report, res=report.sets[key][report.active].hybrid;
  const pass=res.answerable>0&&res.top3*100>=state.threshold,counts={};
  for(const r of res.results.filter(isFailure)){const type=diagnosis(r);counts[type]=(counts[type]||0)+1;}
  const most=Object.keys(counts).sort((a,b)=>counts[b]-counts[a])[0];
  return '<section class="decision" '+(!print?'id="decision"':'')+'><div><span class="sample-label">決策卡 · '+setNames[key]+'</span><h2>'+(!res.answerable?'尚無有答案題':pass?'值得擴大試做':'先改善資料與問法')+'</h2><p>有答案題 '+res.answerable+' 題，前三名命中率 '+(res.answerable?pct(res.top3):'無法計算')+'。無答案題 '+res.unknown+' 題，誤答 '+res.falseAnswers+' 題。</p><p>'+(!res.answerable?'請加入有標註來源的題目再決定。':pass?'達到 '+state.threshold+'% 門檻，可以擴充文件後再驗一次。':'低於 '+state.threshold+'% 門檻；最多失敗來自「'+most+'」，'+fixes[most]+'。')+'</p></div>'+
    (print?'':'<label>前三名命中門檻（%）<input type="number" id="threshold" min="0" max="100" step="0.1" value="'+state.threshold+'"></label>')+'</section>';
}
const labelCounts=(r,known)=>known?[r.labels.answerable.found,r.labels.answerable.possible,r.labels.answerable.none].join('／'):
  [r.labels.unknown.none,r.labels.unknown.possible,r.labels.unknown.found].join('／');
const metricNote='排名只計有答案題。信心欄依欄名順序列出題數：有答案卻找不到為錯拒，無答案卻標示找到為誤答。';
function resultsTable(key){
  const report=state.report,pair=report.sets[key];
  return '<section class="panel results-table"><div class="panel-head"><h2>'+setNames[key]+'比較</h2><small>'+'有答案 '+pair.off.hybrid.answerable+' 題／無答案 '+pair.off.hybrid.unknown+' 題</small></div><div class="scroll" tabindex="0" aria-label="'+setNames[key]+'比較，可橫向捲動"><table><thead><tr><th>詞表</th><th>檢索方式</th><th>第一名</th><th>前三名</th><th>MRR</th><th>有答案<br>找到／可能／找不到</th><th>無答案<br>找不到／可能／找到</th><th>錯拒</th><th>誤答</th><th>中位數</th></tr></thead><tbody>'+
    Object.entries(pair).flatMap(([config,group])=>Object.entries(group).map(([m,r])=>'<tr data-set="'+key+'" data-config="'+config+'" data-mode="'+m+'"><th>'+(config==='off'?'未使用':report.glossaryName)+'</th><th>'+modes[m]+'</th><td>'+(r.answerable?pct(r.top1):'—')+'</td><td>'+(r.answerable?pct(r.top3):'—')+'</td><td>'+(r.answerable?r.mrr.toFixed(4):'—')+'</td><td>'+labelCounts(r,true)+'</td><td>'+labelCounts(r,false)+'</td><td>'+r.refused+'</td><td>'+r.falseAnswers+'</td><td>'+r.median.toFixed(2)+' ms</td></tr>')).join('')+'</tbody></table></div></section>';
}
function currentFailures(){
  const report=state.report;
  return report.sets[selectedSet][failureConfig||report.active][failureMode].results.filter(isFailure);
}
function failureList(rows,print=false){
  return rows.length?rows.map((r,i)=>'<article class="failure"><strong>'+esc(r.q)+'</strong><small>'+diagnosis(r)+'</small><p>預期　'+esc(r.source||'找不到')+(r.keyword?'（'+esc(r.keyword)+'）':'')+'</p><div>實際　'+
    (r.hits.length?r.hits.map(h=>print?'<p>'+esc(h.name)+' · '+loc(h)+'　'+esc(h.text)+'</p>':'<details><summary>'+esc(h.name)+' · '+loc(h)+' · '+h.score.toFixed(3)+'</summary><p>'+esc(h.text)+'</p></details>').join(''):'找不到')+'</div>'+
    (print?'':'<button data-action="failure-syn" data-id="'+i+'">新增同義詞</button>')+'</article>').join(''):'<p class="inset">全部題目皆符合預期。</p>';
}
function changesView(key){
  const change=state.report.changes[key];
  if(!change)return '';
  return '<section class="panel change-card" id="changes"><h2>與上次驗收比較</h2><p>'+setNames[key]+' · 有答案題的混合檢索前三名命中率</p><strong>'+pct(change.before)+' → '+pct(change.after)+'</strong>'+
    (change.flips.length?'<ul>'+change.flips.map(r=>'<li>'+esc(r.q)+' <small>（'+(r.before?'命中 → 未命中':'未命中 → 命中')+'）</small></li>').join('')+'</ul>':'<p>沒有題目改變命中狀態。</p>')+'</section>';
}
function reportView(){
  const report=state.report, pair=report.sets[selectedSet],hybrid=pair[report.active].hybrid;
  const configs={off:'未使用詞表'};if(pair.on)configs.on=report.glossaryName;
  return '<div class="section-title"><h2>混合檢索結果</h2><label>題庫 <select id="set-select">'+options(Object.fromEntries(Object.keys(report.sets).map(k=>[k,setNames[k]])),selectedSet)+'</select></label></div>'+
    '<p>'+configs[report.active]+' · '+hybrid.answerable+' 道有答案題計入排名'+(report.demo?' · 含虛構示範資料':'')+'</p>'+
    '<div class="metrics result-stats">'+stat('第一名命中率',hybrid.answerable?pct(hybrid.top1):'—')+stat('前三名命中率',hybrid.answerable?pct(hybrid.top3):'—')+stat('平均倒數排名',hybrid.answerable?hybrid.mrr.toFixed(4):'—')+stat('回應時間中位數',hybrid.median.toFixed(2),'ms')+'</div>'+
    decision(selectedSet)+changesView(selectedSet)+'<section id="comparison"><div class="section-title"><h2>各設定實測</h2><button data-action="print-report">匯出驗收報告</button></div><p class="metric-note">'+metricNote+'</p>'+
    Object.keys(report.sets).map(resultsTable).join('')+'</section>'+
    '<section class="panel"><div class="panel-head wrap"><h2>失敗明細</h2><div class="actions wrap"><label>詞表 <select id="failure-config">'+options(configs,failureConfig||report.active)+'</select></label><label>檢索方式 <select id="failure-mode">'+options(modes,failureMode)+'</select></label></div></div><div id="fail-list">'+failureList(currentFailures())+'</div></section>';
}
function testView(){
  const report=state.report;
  if(report&&!report.sets[selectedSet])selectedSet=Object.keys(report.sets)[0];
  const changed=report&&JSON.stringify(state.glossary)!==JSON.stringify(report.active==='on'?report.glossary:[]);
  return heading('逐題核對來源與原文，量出文件能回答多少問題。','<button class="primary" data-action="run" '+(!state.cases.length&&!state.held.length?'disabled':'')+'>'+icon('play')+(report?'重新驗收':'執行驗收')+'</button>')+
    '<div class="actions wrap glossary-actions"><span>本機詞表 '+state.glossary.length+' 組</span>'+loadGlossary+'<button data-action="open-glossary">管理同義詞</button></div>'+
    (changed?'<p class="inset">詞表已變更。重新驗收後可比較命中率與改變的題目。</p>':'')+
    (report?reportView():'<div class="test-intro"><div><h2>以同一組題目比較三種檢索</h2><p>開發題可編輯；保留題用於檢查新問法。</p></div><strong>'+(state.cases.length+state.held.length+state.held2.length)+' <small>題待驗收</small></strong></div>')+
    '<section class="panel"><div class="panel-head wrap"><div><h2>開發題庫</h2><small>'+state.cases.length+' 題'+(state.cases.some(c=>c.demo)?' · 含虛構示範資料':'')+'</small></div><div class="actions wrap"><button data-action="new-case">新增題目</button><button data-action="import-cases">匯入 CSV</button><button data-action="export">匯出 CSV</button></div></div>'+
    state.cases.map((c,i)=>'<div class="case-row"><span>'+(i+1)+'</span><div><b>'+esc(c.q)+'</b><small>'+esc(c.source||'預期找不到')+' '+esc(c.keyword)+'</small></div><button data-action="edit-case" data-id="'+i+'">編輯</button></div>').join('')+'</section>'+
    Object.entries({held:state.held,held2:state.held2}).filter(([,cases])=>cases.length).map(([k,cases])=>'<details class="panel held-list"><summary>'+setNames[k]+' · '+cases.length+' 題 · 虛構示範資料</summary>'+cases.map(c=>'<p>'+esc(c.q)+'<br><small>'+esc(c.source||'預期找不到')+' '+esc(c.keyword)+'</small></p>').join('')+'</details>').join('');
}
function printView(){
  const r=state.report;
  if(!r)return heading('請先執行驗收。','<button data-action="back-test">返回驗收</button>');
  return '<article class="print-report">'+heading((r.demo?'含虛構示範資料 · ':'')+'試驗庫本機檢索評估','<div class="actions wrap no-print"><button data-action="back-test">返回驗收</button><button class="primary" data-action="print">列印或另存 PDF</button></div>')+
    '<section class="report-meta"><p>驗收日期　'+esc(new Date(r.date).toLocaleString('zh-TW'))+'　｜　'+r.docs+' 份文件 · '+r.rows+' 段</p><p>決策設定　混合檢索（BM25 55%、字元 45%） · '+(r.active==='on'?'本機詞表 '+r.glossary.length+' 組':'未使用詞表')+' · 前三名門檻 '+state.threshold+'%</p><p>'+metricNote+'</p></section>'+
    Object.keys(r.sets).map(resultsTable).join('')+Object.keys(r.sets).map(k=>decision(k,true)).join('')+
    Object.entries(r.sets).map(([k,pair])=>'<section class="panel"><div class="panel-head"><h2>'+setNames[k]+'失敗明細</h2><small>決策採用的混合檢索</small></div>'+failureList(pair[r.active].hybrid.results.filter(isFailure),true)+'</section>').join('')+'</article>';
}

const pathCosts=[
  ['地端 GPU 主機',[['gpu','主機購置費（元）'],['power','每月電費（元）'],['maint','每月維護（元）']],c=>c.gpu+c.months*(c.power+c.maint)],
  ['雲端 API',[['input','每月輸入（百萬詞元）'],['inRate','每百萬輸入詞元（元）'],['output','每月輸出（百萬詞元）'],['outRate','每百萬輸出詞元（元）']],c=>c.months*(c.input*c.inRate+c.output*c.outRate)],
  ['本機試做',[['setup','一次性準備費（元）'],['local','每月電費與維護（元）']],c=>c.setup+c.months*c.local]
];
function costInput(key,label) {
  return '<label>'+label+'<input type="number" min="'+(key==='months'?1:0)+'" step="'+(key==='months'?1:'any')+'" required data-cost="'+key+'" value="'+state.cost[key]+'"><small>預設 '+fmt(defaults[key])+'</small></label>';
}
function costView() {
  return heading('所有金額皆為可調整的假設，以新臺幣估算，未引用市場報價。')+
  '<div class="cost-period">'+costInput('months','試算期間（月）')+'<button data-action="reset-cost">還原預設</button></div><div class="cost-grid">'+
  pathCosts.map(([title,fields,total],i)=>'<section class="panel cost-card"><h2>'+title+'</h2><small>期間總成本</small><strong data-total="'+i+'">'+money(total(state.cost))+'</strong>'+fields.map(([k,l])=>costInput(k,l)).join('')+'</section>').join('')+'</div>';
}
function helpView() {
  return heading('從一個人的瀏覽器試做，到辦公室內的共用服務。')+
    '<section class="panel guide">'+[
    ['資料存在哪裡？','檔案在瀏覽器內解析，文件、索引、題庫與驗收結果放在這個網站的 IndexedDB。介面與解析器會在初次載入後快取；右上角顯示「離線就緒」後即可斷網。開啟開發者工具的網路面板並清空紀錄，再匯入或查詢，就能自行核對請求數。清除網站資料或結束無痕工作階段會失去資料。'],
    ['如何找段落？','文字先做全半形正規化、大小寫與連字號統一。BM25 比對中文雙字詞、英文單字及完整料號；字元檢索以二至三字片段的 TF-IDF 向量計算餘弦相似度。混合分數為正規化 BM25 的 55% 加上餘弦分數的 45%。有比對到文字特徵或數量級距就依分數列出前三段。首段涵蓋過半內容詞標示「找到」，其餘標示「可能相關」。疑問詞先移除，單字可低權重比對。標題、分類與 CSV 表頭也納入，命中的詞表用語會顯示在結果旁。'],
    ['命中率怎麼算？','來源檔名須相同，若有填關鍵字，也須出現在該段。第一名與前三名分別統計前一段、前三段內命中的比例。MRR 是首個命中名次倒數的平均，前三段皆錯計為零。這三項指標只計有答案題。無答案題另列信心分布，標示「找到」計為誤答。'],
    ['哪些文件可用？','支援 UTF-8 的 TXT、Markdown、CSV、HTML，以及含文字的 PDF 與 DOCX 本文。PDF 掃描影像沒有文字層時需先做文字辨識。段落行號以擷取出的本文為準。表格可能被拆列，圖表、頁首頁尾及複雜版面可能遺失脈絡。'],
    ['如何解讀結果？','本工具找出答案所在的段落，不會自己編寫答案。文件缺漏、同義改寫、料號相似或價格欄位拆散都可能影響排序。請打開失敗明細，核對原文後再調整資料與題庫。'],
    ['試做成功後呢？','瀏覽器分頁適合個人試做。若要提供全公司使用，可將同一套索引邏輯移到辦公室的一台電腦，在區域網路內加入帳號、存取權限與備份。日後有需要，再評估小型本機語言模型。']
    ].map(([title,p])=>'<article><h2>'+title+'</h2><p>'+p+'</p></article>').join('')+'</section>';
}
function render() {
  const r=route();
  document.title=routes[r]+'｜試驗庫';
  document.querySelectorAll('nav a').forEach(a=>{if(a.hash==='#'+r)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});
  main.innerHTML=({docs:docsView,ask:askView,test:testView,glossary:glossaryView,report:printView,cost:costView,help:helpView})[r]();
  drawBoard(main.querySelector('canvas'));
}
function openDialog(title,body) {
  $('#dialog-body').innerHTML='<h2>'+title+'</h2>'+body+'<p class="dialog-feedback" role="alert"></p>';
  if(!dialog.open)dialog.showModal();
}
function addDialog() {
  openDialog('新增文件','<div id="upload-area"><label class="picker">選擇或拖入檔案<input id="files" type="file" multiple accept=".txt,.md,.csv,.html,.htm,.pdf,.docx"></label><small>文字、Markdown、CSV、HTML、文字型 PDF 與 DOCX；掃描圖片需先辨識文字。</small></div><form id="paste" class="form"><h3>貼上文字</h3><label>文件名稱<input id="paste-name" required placeholder="例如：交班筆記.txt"></label><label>文件內容<textarea id="paste-text" rows="5" required></textarea></label><button class="primary">加入索引</button></form><p id="file-errors" role="alert"></p>');
}
function caseDialog(id=-1) {
  const c=state.cases[id]??{q:'',source:'',keyword:''};
  openDialog(id<0?'新增題目':'編輯題目','<form id="case-form" data-id="'+id+'" class="form"><label>問題<textarea id="case-q" required>'+esc(c.q)+'</textarea></label><label>預期來源（無答案請留空）<input id="case-src" list="sources" value="'+esc(c.source)+'"></label><datalist id="sources">'+state.docs.map(d=>'<option value="'+esc(d.name)+'">').join('')+'</datalist><label>預期關鍵字（選填）<input id="case-key" value="'+esc(c.keyword)+'"></label><div class="actions"><button class="primary">儲存題目</button>'+(id>=0?'<button type="button" data-action="del-case" data-id="'+id+'">刪除題目</button>':'')+'</div></form>');
}
function checkNames(docs) {
  const names=new Set(state.docs.map(d=>d.name));
  for(const d of docs){if(names.has(d.name))throw Error('已有同名文件「'+d.name+'」，請改名後加入。'); names.add(d.name);}
}
async function addFiles(files) {
  const docs=[],errors=[];
  for(const f of files) {
    try {const doc=await readDocument(f);checkNames([...docs,doc]);docs.push(doc);}
    catch(e){errors.push(f.name+'：'+(/[\u4e00-\u9fff]/.test(e.message)?e.message:'無法讀取，請確認檔案完整且未加密。'));}
  }
  if(docs.length)await setDocs([...state.docs,...docs]);
  render();
  if(errors.length) {if(!$('#file-errors')||!dialog.open)addDialog();$('#file-errors').textContent=errors.join('\n');}
  else if(dialog.open) dialog.close();
  if(docs.length)note('已建立 '+docs.length+' 份文件的索引。');
}
async function runTests() {
  if(!state.cases.length&&!state.held.length){note('請先新增驗收題目。');return;}
  const report=assess(state);failureConfig=null;failureMode='hybrid';
  if(!report.sets[selectedSet])selectedSet=Object.keys(report.sets)[0];
  await save({report});
  jump('test'); window.scrollTo(0,0);
}
function downloadCSV(contents=exportCases(state.cases),filename='試驗庫題庫.csv') {
  const url=URL.createObjectURL(new Blob([contents],{type:'text/csv;charset=utf-8'}));
  const a=document.createElement('a'); a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),5000);
}
async function action(name,id) {
  switch(name) {
    case 'add':addDialog();break;
    case 'demo':{
      const others=state.docs.filter(d=>!d.demo);
      if(sampleDocs.some(d=>others.some(o=>o.name===d.name)))throw Error('自有文件與示範公司檔名重複，請先調整檔名。');
      await setDocs([...sampleDocs,...others],{demoLoaded:true,held:heldoutCases,held2:heldoutV2,cases:[...sampleCases,...state.cases.filter(c=>!c.demo)]});
      render();note('已載入 31 份虛構示範文件、40 道開發題與兩組各 30 道保留題。');break;
    }
    case 'example':case 'try':searchNow(sampleCases[name==='example'?1:id].q,method);jump('ask');break;
    case 'run':await runTests();break;
    case 'next':case 'prev':page+=name==='next'?1:-1;$('#doc-list').innerHTML=docList();break;
    case 'view':{const d=state.docs[id];openDialog(esc(d.name),'<small>'+esc(d.demo?'虛構示範資料':d.group)+'</small><pre>'+esc(d.text)+'</pre>');break;}
    case 'remove':openDialog('移除文件','<p>從本機索引移除「'+esc(state.docs[id].name)+'」？</p><button class="primary" data-action="confirm-remove" data-id="'+id+'">確認移除</button>');break;
    case 'confirm-remove':await setDocs(state.docs.filter((_,i)=>i!==id));dialog.close();render();break;
    case 'new-case':caseDialog();break;
    case 'edit-case':caseDialog(id);break;
    case 'del-case':await save({cases:state.cases.filter((_,i)=>i!==id),report:null});dialog.close();render();break;
    case 'export':downloadCSV();break;
    case 'import-cases':openDialog('匯入驗收題庫','<p>匯入後取代目前題庫。可先匯出 CSV 保留原題。</p><p>欄位順序為問題、預期來源、預期關鍵字。</p><label class="picker">選擇 CSV 檔案<input type="file" accept=".csv" id="case-file"></label>');break;
    case 'print-report':jump('report');break;
    case 'print':window.print();break;
    case 'back-test':jump('test');break;
    case 'open-glossary':jump('glossary');break;
    case 'sample-glossary':{
      // Existing groups are editable company data. Merge intersecting sets transitively.
      let groups=state.glossary.map(g=>[...g]);
      for(const demo of sampleGlossary){
        const terms=new Set(demo.map(normalizeTerm));
        const intersect=groups.filter(g=>g.some(v=>terms.has(normalizeTerm(v))));
        const merged=new Map([...intersect.flat(),...demo].map(v=>[normalizeTerm(v),v]));
        groups=groups.filter(g=>!intersect.includes(g));groups.push([...merged.values()]);
      }
      await changeGlossary(groups);note('已合併示範同義詞表。可重新驗收查看變化。');break;
    }
    case 'new-syn':synDialog();break;
    case 'edit-syn':synDialog(id);break;
    case 'ask-syn':synDialog(-1,{q:query});break;
    case 'failure-syn':synDialog(-1,currentFailures()[id]);break;
    case 'delete-syn':await changeGlossary(state.glossary.filter((_,i)=>i!==id));break;
    case 'export-syn':downloadCSV(glossaryCSV(state.glossary),'試驗庫同義詞表.csv');break;
    case 'import-syn':openDialog('匯入同義詞表','<p>匯入後取代本機詞表。第一列填「同義詞組」，之後每列用逗號分隔同組詞彙。</p><label class="picker">選擇 CSV<input type="file" id="syn-file" accept=".csv"></label>');break;
    case 'reset-cost':await save({cost:{...defaults}});render();break;
  }
}
async function guarded(fn) {
  operations=operations.then(fn).catch(e=>note(e.message||'操作失敗，請再試一次。'));
  return operations;
}
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-action]');
  if(b)guarded(()=>action(b.dataset.action,Number(b.dataset.id)));
});
document.addEventListener('submit',e=>{
  if(e.target.method==='dialog')return;
  e.preventDefault();
  guarded(async()=>{
    if(e.target.id==='ask-form'){
      searchNow($('#question').value,$('#method').value);render();
    }else if(e.target.id==='syn-form'){
      const id=Number(e.target.dataset.id),groups=[...state.glossary],terms=$('#syn-terms').value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
      if(id<0)groups.push(terms);else groups[id]=terms;
      await changeGlossary(groups);note('已儲存同義詞，可重新驗收。');
    }else if(e.target.id==='paste'){
      const d={name:$('#paste-name').value.trim(),text:$('#paste-text').value.trim(),group:'貼上文字',demo:false};
      if(!d.name||!d.text)throw Error('請填入文件名稱與內容。');
      checkNames([d]);await setDocs([...state.docs,d]);dialog.close();render();note('文件已加入索引。');
    }else if(e.target.id==='case-form'){
      const id=Number(e.target.dataset.id),cases=[...state.cases];
      const c={q:$('#case-q').value.trim(),source:$('#case-src').value.trim(),keyword:$('#case-key').value.trim()};
      if(!c.q||(!c.source&&c.keyword))throw Error('請填入問題；無答案題請將關鍵字留空。');
      if(id<0)cases.push(c);else cases[id]=c;
      await save({cases,report:null});dialog.close();render();
    }
  });
});
document.addEventListener('input',e=>{
  if(e.target.id==='filter'){filter=e.target.value;page=0;$('#doc-list').innerHTML=docList();}
  if(e.target.dataset.cost && e.target.checkValidity()){
    const cost=readCosts();
    if(cost)pathCosts.forEach((p,i)=>{$('[data-total="'+i+'"]').textContent=money(p[2](cost));});
  }
});
function readCosts() {
  const inputs=[...main.querySelectorAll('[data-cost]')];
  if(!inputs.length||inputs.some(n=>!n.checkValidity()))return null;
  return Object.fromEntries(inputs.map(n=>[n.dataset.cost,n.valueAsNumber]));
}
document.addEventListener('change',e=>{
  const el=e.target;
  guarded(async()=>{
    if(el.id==='syn-file'&&el.files[0])await changeGlossary(parseGlossaryCSV(await el.files[0].text()));
    if(el.id==='set-select'){selectedSet=el.value;failureConfig=null;render();}
    if(el.id==='failure-mode'||el.id==='failure-config'){
      failureMode=$('#failure-mode').value;failureConfig=$('#failure-config').value;
      $('#fail-list').innerHTML=failureList(currentFailures());
    }
    if(el.id==='files')await addFiles([...el.files]);
    if(el.id==='case-file' && el.files[0]){
      const cases=importCases(await el.files[0].text());if(!cases.length)throw Error('題庫沒有題目。');
      await save({cases,report:null});dialog.close();render();note('已匯入 '+cases.length+' 題。');
    }
    if(el.id==='threshold'){
      if(el.value===''||!el.checkValidity()){el.reportValidity();return;}
      await save({threshold:el.valueAsNumber});render();
    }
    if(el.id==='method'&&answer!==null){searchNow($('#question').value,el.value);render();}
    if(el.dataset.cost){const cost=readCosts();if(cost)await save({cost});else el.reportValidity();}
  });
});
for(const type of ['dragover','drop'])document.addEventListener(type,e=>{
  if(!e.dataTransfer.types.includes('Files'))return;
  e.preventDefault();
  if(type==='drop'&&route()==='docs')guarded(()=>addFiles([...e.dataTransfer.files]));
});
document.addEventListener('keydown',e=>{if(e.target.id==='drop'&&['Enter',' '].includes(e.key)){e.preventDefault();addDialog();}});
const stored=localStorage.getItem('shiyanku-theme');
document.documentElement.dataset.theme=stored??(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');
$('#theme').onclick=()=>{
  const t=document.documentElement.dataset.theme==='dark'?'light':'dark';
  document.documentElement.dataset.theme=t;localStorage.setItem('shiyanku-theme',t);
};
window.addEventListener('hashchange',()=>{if(dialog.open)dialog.close();render();window.scrollTo(0,0);main.focus({preventScroll:true});});
try{
  const saved=await restore();
  if(saved){
    state={...state,...saved};
    if(saved.index?.version!==3){
      const demoLoaded=saved.demoLoaded??saved.docs.some(d=>d.demo);
      const docs=saved.docs.map(d=>d.demo?(sampleDocs.find(sample=>sample.name===d.name)??d):d);
      if(saved.index?.version!==2&&demoLoaded&&!docs.some(d=>d.name===sampleDocs.at(-1).name))docs.push(sampleDocs.at(-1));
      await setDocs(docs,{demoLoaded,held:demoLoaded?heldoutCases:[],held2:demoLoaded?heldoutV2:[]});
    }
  }
}catch{note('無法開啟本機資料庫，請檢查瀏覽器的網站儲存設定。');}
render();
if('serviceWorker' in navigator){
  try{
    await navigator.serviceWorker.register('./sw.js');
    await navigator.serviceWorker.ready;
    if(!navigator.serviceWorker.controller)await new Promise(resolve=>navigator.serviceWorker.addEventListener('controllerchange',resolve,{once:true}));
    $('#offline').textContent='離線就緒';
  }catch{$('#offline').textContent='離線快取不可用';}
}
