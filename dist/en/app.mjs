import {buildIndex, indexBytes, retrieve, contextWindow, confidence, isFailure, fold, tokens, grams} from '../engine.mjs';
import {sampleDocs,sampleCases} from './sample.mjs';
import {heldoutCases} from './heldout.mjs';
import {heldoutV2} from './edition.mjs';
import {sampleGlossary,normalizeTerm,validateGlossary,parseGlossaryCSV,glossaryCSV} from './glossary.mjs';
import {assess,modeNames,setNames} from './assessment.mjs';
import {exportCases,importCases} from './csv.mjs';
import {readDocument} from './files.mjs';
import {restore,persist} from './store.mjs';
import {drawBoard} from '../board.mjs';

import {offlineReady} from '../offline.mjs';

export async function mount(){
const controller=new AbortController();
const listen=(target,type,handler)=>target.addEventListener(type,handler,{signal:controller.signal});
const $ = s=>document.querySelector(s);
const esc = v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = n=>n.toLocaleString('en-US',{maximumFractionDigits:2});
const pct = n=>fmt(n*100)+'%';
const money=n=>'NT$ '+fmt(Math.round(n));
const modes=modeNames;
const routes={docs:'Document workspace',ask:'Passage search',test:'Retrieval acceptance',glossary:'Glossary',report:'Acceptance report',cost:'Costs',help:'User guide'};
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
const addBtn='<button class="primary" data-action="add">'+icon('plus')+'Add document</button>';
function docsView() {
  const demo=state.docs.some(d=>d.demo);
  return heading('Manage the documents staff can search.',addBtn)+
  '<section class="hero"><div class="hero-copy"><span class="sample-label">Fictional sample data</span><h2>Clearisle Electronics Assembly</h2><p>Load sample company → Run acceptance. See which passages answer 70 staff questions across 31 documents.</p>'+
  (demo?'<div class="actions"><button class="on-dark" data-action="run">Run acceptance</button><button class="outline-light" data-action="example">Try a materials question</button></div>':
  '<button class="on-dark" data-action="demo">'+icon('stack')+'Load sample company</button>')+
  '</div><div class="board"><canvas width="520" height="240" aria-label="Illustration of a Clearisle circuit board" role="img"></canvas></div></section>'+
  '<section class="metrics" aria-label="Index statistics">'+
  stat('Documents indexed',state.docs.length,' docs')+stat('Searchable passages',state.index.rows.length,' passages')+
  stat('Index size',fmt(state.bytes/1024),'KiB')+stat('Indexing time',fmt(state.ms),'ms')+'</section>'+
  '<section class="panel"><div class="panel-head"><h2>Document list</h2><label class="search-filter">'+icon('glass')+'<input id="filter" placeholder="Filter by filename" aria-label="Filter by filename" value="'+esc(filter)+'"></label></div><div id="doc-list">'+docList()+'</div></section>'+
  '<div id="drop" class="drop" tabindex="0" role="button" data-action="add">'+icon('plus')+'Drop files here, choose files or paste text</div>';
}
function stat(label,value,unit='') {return '<div class="stat"><span>'+label+'</span><strong>'+value+'<small>'+unit+'</small></strong></div>';}
function docList() {
  const list=state.docs.filter(d=>fold(d.name).includes(fold(filter)));
  if(!list.length)return '<div class="empty"><b>'+(state.docs.length?'No matching documents':'No documents yet')+'</b><p>'+(state.docs.length?'Try another filename.':'Load the sample company or add your first document.')+'</p></div>';
  const size=6, pages=Math.ceil(list.length/size);
  page=Math.max(0,Math.min(page,pages-1));
  return '<table class="docs"><thead><tr><th>Source document</th><th>Group</th><th>Passages</th><th><span class="sr">Actions</span></th></tr></thead><tbody>'+
    list.slice(page*size,(page+1)*size).map(d=>'<tr><td><button class="filelink" data-action="view" data-id="'+state.docs.indexOf(d)+'">'+icon('file')+esc(d.name)+'</button>'+(d.demo?'<small class="origin">Fictional sample data</small>':'')+'</td><td>'+esc(d.group)+'</td><td>'+state.index.rows.filter(r=>r.name===d.name).length+'</td><td><button class="quiet" data-action="remove" data-id="'+state.docs.indexOf(d)+'" aria-label="Remove '+esc(d.name)+'">Remove</button></td></tr>').join('')+
    '</tbody></table><div class="pager"><span>Total: '+list.length+' documents</span><div><button data-action="prev" '+(!page?'disabled':'')+' aria-label="Previous page">‹</button> '+(page+1)+' / '+pages+' <button data-action="next" '+(page+1===pages?'disabled':'')+' aria-label="Next page">›</button></div></div>';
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
const loc=h=>h.start===h.end?'Line '+h.start+'':'Line '+h.start+'–'+h.end+'';
function searchNow(q,m) {
  query=q;method=m;
  const t=performance.now();answer=retrieve(state.index,query,method,state.glossary);elapsed=performance.now()-t;
}
function passage(h,i){
  const context=contextWindow(state.index,h.id);
  const aliases=h.applied.map(a=>esc(a.from)+' → '+esc(a.to)).join(', ');
  return '<article class="passage"><div class="result-head"><span class="rank">'+(i+1)+'</span><b>'+esc(h.name)+'</b><span>'+loc(h)+'</span></div>'+
    (h.header?'<small>Fields: '+esc(h.header)+'</small>':'')+'<p>'+highlight(h.text,[query,...h.applied.map(a=>a.to)].join(' '))+'</p>'+
    '<div class="score">'+(state.docs.find(d=>d.name===h.name)?.demo?'Fictional sample data · ':'')+'Content coverage '+pct(h.coverage)+' · Score '+h.score.toFixed(3)+
    (method==='hybrid'?' (BM25 '+h.bm.toFixed(3)+' × 55% + character score '+h.ng.toFixed(3)+' × 45%)':'')+
    (h.rangeMatches?' · Quantity in range':'')+'</div>'+(aliases?'<small>Synonyms applied: '+aliases+'</small>':'')+
    (context.length?'<details class="context"><summary>Surrounding passages</summary>'+context.map(r=>'<p><small>'+loc(r)+'</small>　'+esc(r.text)+'</p>').join('')+'</details>':'')+'</article>';
}
const levelNames={found:'Found',possible:'Possibly relevant',none:'Not found'};
const levelNotes={found:'The first passage covers more than half of the content terms. Check the source below.',possible:'Only some text matches. Read the passages before relying on them.',none:'No passage matched the search terms or their features.'};
function askView() {
  const level=answer&&confidence(answer);
  const examples=state.docs.some(d=>d.demo)?'<div class="examples"><span>Sample questions</span>'+[1,8,18].map(i=>'<button type="button" data-action="try" data-id="'+i+'">'+esc(sampleCases[i].q)+'</button>').join('')+'</div>':'';
  return heading('Search returns passages from your documents. Read the source for the answer.')+
  '<form id="ask-form" class="panel form-panel"><label for="question">What would you like to look up?</label><div class="question-line"><input id="question" required value="'+esc(query)+'" placeholder="Enter a question, part number or keyword"><button class="primary">'+icon('glass')+'Search</button></div><label class="inline">Method <select id="method">'+Object.entries(modes).map(([v,l])=>'<option value="'+v+'" '+(method===v?'selected':'')+'>'+l+'</option>').join('')+'</select></label>'+examples+'</form>'+
  (answer===null?'':'<section class="test-intro confidence"><div><h2 id="confidence">'+levelNames[level]+'</h2><p>'+levelNotes[level]+'</p></div>'+
    (level==='possible'?'<button data-action="ask-syn">Add a synonym</button>':'')+'</section>'+
    (answer.length?'<div class="section-title"><h2>Search results</h2><span>'+answer.length+' passages · '+fmt(elapsed)+' ms</span></div>'+answer.map(passage).join(''):''));
}
function diagnosis(r){
  if(!r.source)return 'False assurance';
  if(!state.docs.some(d=>d.name===r.source))return 'Missing source';
  if(r.source.toLowerCase().endsWith('.csv'))return 'Table lookup';
  if(r.hits.some(h=>h.name===r.source))return 'Expected keyword missing';
  return 'Vocabulary or ranking';
}
const fixes={'False assurance':'check whether the similar passage actually answers the question','Missing source':'add the expected source document','Table lookup':'check that the column headers and values describe the same row','Expected keyword missing':'compare the keyword with the passage boundaries','Vocabulary or ranking':'compare staff wording with the source'};
const options=(values,current)=>Object.entries(values).map(([v,label])=>'<option value="'+esc(v)+'" '+(current===v?'selected':'')+'>'+esc(label)+'</option>').join('');
function synDialog(id=-1,failure=null){
  const context=failure?'<p>'+esc(failure.q)+'</p>'+('source' in failure?'<small>Expected: '+esc(failure.source||'Not found')+' '+esc(failure.keyword)+'</small>':''):'';
  openDialog(id<0?'Add synonyms':'Edit synonyms',context+'<form id="syn-form" data-id="'+id+'" class="form"><label>Equivalent terms (one per line, at least two)<textarea id="syn-terms" rows="5" required>'+esc((state.glossary[id]||[]).join('\n'))+'</textarea></label><button class="primary">Save synonyms</button></form>');
}
async function changeGlossary(groups){
  await save({glossary:validateGlossary(groups)});
  if(route()==='ask'&&answer)searchNow(query,method);else answer=null;
  if(dialog.open)dialog.close();
  render();
}
const loadGlossary='<button data-action="sample-glossary">Load sample glossary</button>';
function glossaryView(){
  return heading('Group the words staff use for the same thing. Each term can match in either direction.','<button class="primary" data-action="new-syn">Add synonyms</button>')+
    '<section class="test-intro"><div><h2>Clearisle sample glossary</h2><p>Fictional sample data · '+sampleGlossary.length+' groups. Loading merges these with your local glossary.</p></div>'+loadGlossary+'</section>'+
    '<section class="panel"><div class="panel-head"><h2>Local glossary · '+state.glossary.length+' groups</h2><div class="actions wrap"><button data-action="import-syn">Import CSV</button><button data-action="export-syn">Export CSV</button></div></div>'+
    (state.glossary.length?state.glossary.map((g,i)=>'<div class="syn-row"><b>'+g.map(esc).join(' = ')+'</b><div><button data-action="edit-syn" data-id="'+i+'">Edit</button> <button data-action="delete-syn" data-id="'+i+'">Delete</button></div></div>').join(''):'<p class="inset">No synonyms yet. Run acceptance and add vocabulary from a missed question.</p>')+'</section>';
}
function decision(key,print=false){
  const report=state.report, res=report.sets[key][report.active].hybrid;
  const pass=res.answerable>0&&res.top3*100>=state.threshold,counts={};
  for(const r of res.results.filter(isFailure)){const type=diagnosis(r);counts[type]=(counts[type]||0)+1;}
  const most=Object.keys(counts).sort((a,b)=>counts[b]-counts[a])[0];
  return '<section class="decision" '+(!print?'id="decision"':'')+'><div><span class="sample-label">Decision card · '+setNames[key]+'</span><h2>'+(!res.answerable?'No answerable questions':pass?'Expand the trial':'Improve the sources and wording')+'</h2><p>Answerable questions: '+res.answerable+'. Top-three hit rate: '+(res.answerable?pct(res.top3):'unavailable')+'. Unanswerable questions: '+res.unknown+'. False assurances: '+res.falseAnswers+'.</p><p>'+(!res.answerable?'Add questions with a known source before making a decision.':pass?'The result meets the '+state.threshold+'% target. Try a larger document set and measure again.':'The result falls below the '+state.threshold+'% target. The most frequent issue was “'+most+'”; '+fixes[most]+'.')+'</p></div>'+
    (print?'':'<label>Top-three target (%)<input type="number" id="threshold" min="0" max="100" step="0.1" value="'+state.threshold+'"></label>')+'</section>';
}
const labelCounts=(r,known)=>known?[r.labels.answerable.found,r.labels.answerable.possible,r.labels.answerable.none].join('/'):
  [r.labels.unknown.none,r.labels.unknown.possible,r.labels.unknown.found].join('/');
const metricNote='Ranking uses answerable questions only. A false refusal means an answerable question was labelled Not found. A false assurance means an unanswerable question was labelled Found.';
function resultsTable(key){
  const report=state.report,pair=report.sets[key];
  return '<section class="panel results-table"><div class="panel-head"><h2>'+setNames[key]+' comparison</h2><small>'+'Answerable: '+pair.off.hybrid.answerable+' / Unanswerable: '+pair.off.hybrid.unknown+' questions</small></div><div class="scroll" tabindex="0" aria-label="'+setNames[key]+' comparison, scroll horizontally"><table><thead><tr><th>Glossary</th><th>Method</th><th>Hit@1</th><th>Hit@3</th><th>MRR</th><th>Answerable<br>Found / Possible / None</th><th>Unanswerable<br>None / Possible / Found</th><th>False refusals</th><th>False assurances</th><th>Median</th></tr></thead><tbody>'+
    Object.entries(pair).flatMap(([config,group])=>Object.entries(group).map(([m,r])=>'<tr data-set="'+key+'" data-config="'+config+'" data-mode="'+m+'"><th>'+(config==='off'?'Off':report.glossaryName)+'</th><th>'+modes[m]+'</th><td>'+(r.answerable?pct(r.top1):'—')+'</td><td>'+(r.answerable?pct(r.top3):'—')+'</td><td>'+(r.answerable?r.mrr.toFixed(4):'—')+'</td><td>'+labelCounts(r,true)+'</td><td>'+labelCounts(r,false)+'</td><td>'+r.refused+'</td><td>'+r.falseAnswers+'</td><td>'+r.median.toFixed(2)+' ms</td></tr>')).join('')+'</tbody></table></div></section>';
}
function currentFailures(){
  const report=state.report;
  return report.sets[selectedSet][failureConfig||report.active][failureMode].results.filter(isFailure);
}
function failureList(rows,print=false){
  return rows.length?rows.map((r,i)=>'<article class="failure"><strong>'+esc(r.q)+'</strong><small>'+diagnosis(r)+'</small><p>Expected: '+esc(r.source||'Not found')+(r.keyword?' ('+esc(r.keyword)+')':'')+'</p><div>Returned: '+
    (r.hits.length?r.hits.map(h=>print?'<p>'+esc(h.name)+' · '+loc(h)+'　'+esc(h.text)+'</p>':'<details><summary>'+esc(h.name)+' · '+loc(h)+' · '+h.score.toFixed(3)+'</summary><p>'+esc(h.text)+'</p></details>').join(''):'Not found')+'</div>'+
    (print?'':'<button data-action="failure-syn" data-id="'+i+'">Add synonyms</button>')+'</article>').join(''):'<p class="inset">All questions met their expected outcome.</p>';
}
function changesView(key){
  const change=state.report.changes[key];
  if(!change)return '';
  return '<section class="panel change-card" id="changes"><h2>Change since last run</h2><p>'+setNames[key]+' · Hybrid top-three hit rate on answerable questions</p><strong>'+pct(change.before)+' → '+pct(change.after)+'</strong>'+
    (change.flips.length?'<ul>'+change.flips.map(r=>'<li>'+esc(r.q)+' <small> ('+(r.before?'Hit → Miss':'Miss → Hit')+')</small></li>').join('')+'</ul>':'<p>No questions changed hit status.</p>')+'</section>';
}
function reportView(){
  const report=state.report, pair=report.sets[selectedSet],hybrid=pair[report.active].hybrid;
  const configs={off:'Glossary off'};if(pair.on)configs.on=report.glossaryName;
  return '<div class="section-title"><h2>Hybrid results</h2><label>Question set <select id="set-select">'+options(Object.fromEntries(Object.keys(report.sets).map(k=>[k,setNames[k]])),selectedSet)+'</select></label></div>'+
    '<p>'+configs[report.active]+' · '+hybrid.answerable+' answerable questions included in ranking'+(report.demo?' · Includes fictional sample data':'')+'</p>'+
    '<div class="metrics result-stats">'+stat('Top-one hit rate',hybrid.answerable?pct(hybrid.top1):'—')+stat('Top-three hit rate',hybrid.answerable?pct(hybrid.top3):'—')+stat('Mean reciprocal rank',hybrid.answerable?hybrid.mrr.toFixed(4):'—')+stat('Median search time',hybrid.median.toFixed(2),'ms')+'</div>'+
    decision(selectedSet)+changesView(selectedSet)+'<section id="comparison"><div class="section-title"><h2>Measured settings</h2><button data-action="print-report">Export acceptance report</button></div><p class="metric-note">'+metricNote+'</p>'+
    Object.keys(report.sets).map(resultsTable).join('')+'</section>'+
    '<section class="panel"><div class="panel-head wrap"><h2> failures</h2><div class="actions wrap"><label>Glossary <select id="failure-config">'+options(configs,failureConfig||report.active)+'</select></label><label>Method <select id="failure-mode">'+options(modes,failureMode)+'</select></label></div></div><div id="fail-list">'+failureList(currentFailures())+'</div></section>';
}
function testView(){
  const report=state.report;
  if(report&&!report.sets[selectedSet])selectedSet=Object.keys(report.sets)[0];
  const changed=report&&JSON.stringify(state.glossary)!==JSON.stringify(report.active==='on'?report.glossary:[]);
  return heading('Check the source passage against each expected answer.','<button class="primary" data-action="run" '+(!state.cases.length&&!state.held.length?'disabled':'')+'>'+icon('play')+(report?'Run again':'Run acceptance')+'</button>')+
    '<div class="actions wrap glossary-actions"><span>Local glossary: '+state.glossary.length+' groups</span>'+loadGlossary+'<button data-action="open-glossary">Manage glossary</button></div>'+
    (changed?'<p class="inset">The glossary has changed. Run acceptance again to see which results changed.</p>':'')+
    (report?reportView():'<div class="test-intro"><div><h2>Compare three methods on the same questions</h2><p>Edit the development set. Use the held-out set to check unfamiliar wording.</p></div><strong>'+(state.cases.length+state.held.length+state.held2.length)+' <small>questions to check</small></strong></div>')+
    '<section class="panel"><div class="panel-head wrap"><div><h2>Development set</h2><small>'+state.cases.length+' questions'+(state.cases.some(c=>c.demo)?' · Includes fictional sample data':'')+'</small></div><div class="actions wrap"><button data-action="new-case">Add question</button><button data-action="import-cases">Import CSV</button><button data-action="export">Export CSV</button></div></div>'+
    state.cases.map((c,i)=>'<div class="case-row"><span>'+(i+1)+'</span><div><b>'+esc(c.q)+'</b><small>'+esc(c.source||'Expected: Not found')+' '+esc(c.keyword)+'</small></div><button data-action="edit-case" data-id="'+i+'">Edit</button></div>').join('')+'</section>'+
    Object.entries({held:state.held,held2:state.held2}).filter(([,cases])=>cases.length).map(([k,cases])=>'<details class="panel held-list"><summary>'+setNames[k]+' · '+cases.length+' questions · Fictional sample data</summary>'+cases.map(c=>'<p>'+esc(c.q)+'<br><small>'+esc(c.source||'Expected: Not found')+' '+esc(c.keyword)+'</small></p>').join('')+'</details>').join('');
}
function printView(){
  const r=state.report;
  if(!r)return heading('Run acceptance first.','<button data-action="back-test">Back to acceptance</button>');
  return '<article class="print-report">'+heading((r.demo?'Includes fictional sample data · ':'')+'Local retrieval assessment','<div class="actions wrap no-print"><button data-action="back-test">Back to acceptance</button><button class="primary" data-action="print">Print or save PDF</button></div>')+
    '<section class="report-meta"><p>Run date: '+esc(new Date(r.date).toLocaleString('en-US'))+' | '+r.docs+' documents · '+r.rows+' passages</p><p>Decision method: hybrid (55% BM25, 45% character score) · '+(r.active==='on'?'Local glossary: '+r.glossary.length+' groups':'Glossary off')+' · Top-three target '+state.threshold+'%</p><p>'+metricNote+'</p></section>'+
    Object.keys(r.sets).map(resultsTable).join('')+Object.keys(r.sets).map(k=>decision(k,true)).join('')+
    Object.entries(r.sets).map(([k,pair])=>'<section class="panel"><div class="panel-head"><h2>'+setNames[k]+' failures</h2><small>Hybrid method used for the decision</small></div>'+failureList(pair[r.active].hybrid.results.filter(isFailure),true)+'</section>').join('')+'</article>';
}

const pathCosts=[
  ['On-premises GPU',[['gpu','Hardware purchase (NT$)'],['power','Monthly electricity (NT$)'],['maint','Monthly maintenance (NT$)']],c=>c.gpu+c.months*(c.power+c.maint)],
  ['Cloud API',[['input','Monthly input (million tokens)'],['inRate','Input price per million tokens (NT$)'],['output','Monthly output (million tokens)'],['outRate','Output price per million tokens (NT$)']],c=>c.months*(c.input*c.inRate+c.output*c.outRate)],
  ['Local trial',[['setup','One-time setup (NT$)'],['local','Monthly power and maintenance (NT$)']],c=>c.setup+c.months*c.local]
];
function costInput(key,label) {
  return '<label>'+label+'<input type="number" min="'+(key==='months'?1:0)+'" step="'+(key==='months'?1:'any')+'" required data-cost="'+key+'" value="'+state.cost[key]+'"><small>Default: '+fmt(defaults[key])+'</small></label>';
}
function costView() {
  return heading('Edit the assumptions to compare costs in Taiwan dollars. Defaults are illustrative.')+
  '<div class="cost-period">'+costInput('months','Trial period (months)')+'<button data-action="reset-cost">Reset defaults</button></div><div class="cost-grid">'+
  pathCosts.map(([title,fields,total],i)=>'<section class="panel cost-card"><h2>'+title+'</h2><small>Total for period</small><strong data-total="'+i+'">'+money(total(state.cost))+'</strong>'+fields.map(([k,l])=>costInput(k,l)).join('')+'</section>').join('')+'</div>';
}
function helpView() {
  return heading('How the local trial works and what comes next.')+
    '<section class="panel guide">'+[
    ['Where are my files?','Files are read in this browser. Documents, index, glossary and results are kept in IndexedDB. Each language has its own workspace. Once Offline ready appears, disconnect and reload. Clear the network log and try a search to check traffic. Clearing site data or leaving a private session removes saved work.'],
    ['How are passages ranked?','The engine normalizes width, case, hyphens and numbers. BM25 scores words, part codes and Chinese bigrams. Character TF-IDF cosine scores shorter overlaps. Hybrid combines them at 55% and 45%. Titles, groups and table headers contribute context. Up to three passages are returned. The first passage determines the confidence label.'],
    ['How is a hit counted?','The source must match and any expected keyword must appear in that passage. Hit@1 and hit@3 use answerable questions only. MRR@3 averages the reciprocal of the first correct rank, counting a miss as zero. Unanswerable questions have separate confidence counts. Found on an unanswerable question is a false assurance.'],
    ['Which files can I use?','Import UTF-8 TXT, Markdown, CSV or HTML, text-layer PDF and DOCX body text. Scanned images need OCR first. Line numbers refer to extracted text. Tables, graphics and multi-column layouts can lose their reading order.'],
    ['How should I use a result?','Read the original passage. Missing documents, vocabulary differences and similar part codes can affect ranking. Open a failed question to inspect the returned text before changing the glossary.'],
    ['What follows a successful trial?','A browser tab supports an individual trial. A shared office service would need access control, shared document management and backups. A small local language model could be evaluated later.']
    ].map(([title,p])=>'<article><h2>'+title+'</h2><p>'+p+'</p></article>').join('')+'</section>';
}
function render() {
  const r=route();
  document.title=routes[r]+' | Shiyanku — Trial Library';
  document.querySelectorAll('nav a').forEach(a=>{if(a.hash==='#'+r)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});
  main.innerHTML=({docs:docsView,ask:askView,test:testView,glossary:glossaryView,report:printView,cost:costView,help:helpView})[r]();
  drawBoard(main.querySelector('canvas'));
}
function openDialog(title,body) {
  $('#dialog-body').innerHTML='<h2>'+title+'</h2>'+body+'<p class="dialog-feedback" role="alert"></p>';
  if(!dialog.open)dialog.showModal();
}
function addDialog() {
  openDialog('Add document','<div id="upload-area"><label class="picker">Choose or drop files<input id="files" type="file" multiple accept=".txt,.md,.csv,.html,.htm,.pdf,.docx"></label><small>Text, Markdown, CSV, HTML, text-layer PDF and DOCX. Scanned images need OCR first.</small></div><form id="paste" class="form"><h3>Paste text</h3><label>Document name<input id="paste-name" required placeholder="e.g. Shift handover.txt"></label><label>Document text<textarea id="paste-text" rows="5" required></textarea></label><button class="primary">Add to index</button></form><p id="file-errors" role="alert"></p>');
}
function caseDialog(id=-1) {
  const c=state.cases[id]??{q:'',source:'',keyword:''};
  openDialog(id<0?'Add question':'Edit question','<form id="case-form" data-id="'+id+'" class="form"><label>Question<textarea id="case-q" required>'+esc(c.q)+'</textarea></label><label>Expected source (blank if unanswerable)<input id="case-src" list="sources" value="'+esc(c.source)+'"></label><datalist id="sources">'+state.docs.map(d=>'<option value="'+esc(d.name)+'">').join('')+'</datalist><label>Expected keyword (optional)<input id="case-key" value="'+esc(c.keyword)+'"></label><div class="actions"><button class="primary">Save question</button>'+(id>=0?'<button type="button" data-action="del-case" data-id="'+id+'">Delete question</button>':'')+'</div></form>');
}
function checkNames(docs) {
  const names=new Set(state.docs.map(d=>d.name));
  for(const d of docs){if(names.has(d.name))throw Error('A document already uses the name “'+d.name+'”. Choose another name.'); names.add(d.name);}
}
async function addFiles(files) {
  const docs=[],errors=[];
  for(const f of files) {
    try {const doc=await readDocument(f);checkNames([...docs,doc]);docs.push(doc);}
    catch(e){errors.push(f.name+': '+(/[\u4e00-\u9fff]/.test(e.message)?e.message:'Could not read this file. Check that it is complete and unencrypted.'));}
  }
  if(docs.length)await setDocs([...state.docs,...docs]);
  render();
  if(errors.length) {if(!$('#file-errors')||!dialog.open)addDialog();$('#file-errors').textContent=errors.join('\n');}
  else if(dialog.open) dialog.close();
  if(docs.length)note('Indexed '+docs.length+' documents.');
}
async function runTests() {
  if(!state.cases.length&&!state.held.length){note('Add an acceptance question first.');return;}
  const report=assess(state);failureConfig=null;failureMode='hybrid';
  if(!report.sets[selectedSet])selectedSet=Object.keys(report.sets)[0];
  await save({report});
  jump('test'); window.scrollTo(0,0);
}
function downloadCSV(contents=exportCases(state.cases),filename='shiyanku-questions.csv') {
  const url=URL.createObjectURL(new Blob([contents],{type:'text/csv;charset=utf-8'}));
  const a=document.createElement('a'); a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),5000);
}
async function action(name,id) {
  switch(name) {
    case 'add':addDialog();break;
    case 'demo':{
      const others=state.docs.filter(d=>!d.demo);
      if(sampleDocs.some(d=>others.some(o=>o.name===d.name)))throw Error('An imported document has a sample filename. Rename it before loading the sample.');
      await setDocs([...sampleDocs,...others],{demoLoaded:true,held:heldoutCases,held2:heldoutV2,cases:[...sampleCases,...state.cases.filter(c=>!c.demo)]});
      render();note('Loaded 31 fictional documents, 40 development questions and 30 held-out questions.');break;
    }
    case 'example':case 'try':searchNow(sampleCases[name==='example'?1:id].q,method);jump('ask');break;
    case 'run':await runTests();break;
    case 'next':case 'prev':page+=name==='next'?1:-1;$('#doc-list').innerHTML=docList();break;
    case 'view':{const d=state.docs[id];openDialog(esc(d.name),'<small>'+esc(d.demo?'Fictional sample data':d.group)+'</small><pre>'+esc(d.text)+'</pre>');break;}
    case 'remove':openDialog('Remove document','<p>Remove “'+esc(state.docs[id].name)+'” from the local index?</p><button class="primary" data-action="confirm-remove" data-id="'+id+'">Confirm removal</button>');break;
    case 'confirm-remove':await setDocs(state.docs.filter((_,i)=>i!==id));dialog.close();render();break;
    case 'new-case':caseDialog();break;
    case 'edit-case':caseDialog(id);break;
    case 'del-case':await save({cases:state.cases.filter((_,i)=>i!==id),report:null});dialog.close();render();break;
    case 'export':downloadCSV();break;
    case 'import-cases':openDialog('Import question set','<p>Import replaces the development set. Export a copy first if needed.</p><p>Column order: Question, Expected source, Expected keyword.</p><label class="picker">Choose CSV file<input type="file" accept=".csv" id="case-file"></label>');break;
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
      await changeGlossary(groups);note('Sample glossary merged. Run acceptance again to see what changed.');break;
    }
    case 'new-syn':synDialog();break;
    case 'edit-syn':synDialog(id);break;
    case 'ask-syn':synDialog(-1,{q:query});break;
    case 'failure-syn':synDialog(-1,currentFailures()[id]);break;
    case 'delete-syn':await changeGlossary(state.glossary.filter((_,i)=>i!==id));break;
    case 'export-syn':downloadCSV(glossaryCSV(state.glossary),'shiyanku-glossary.csv');break;
    case 'import-syn':openDialog('Import glossary','<p>Import replaces the local glossary. The first row must be Synonym group. Each subsequent row contains equivalent terms, separated by commas.</p><label class="picker">Choose CSV<input type="file" id="syn-file" accept=".csv"></label>');break;
    case 'reset-cost':await save({cost:{...defaults}});render();break;
  }
}
async function guarded(fn) {
  operations=operations.then(fn).catch(e=>note(e.message||'Could not complete the action. Try again.'));
  return operations;
}
listen(document,'click',e=>{
  const b=e.target.closest('[data-action]');
  if(b)guarded(()=>action(b.dataset.action,Number(b.dataset.id)));
});
listen(document,'submit',e=>{
  if(e.target.method==='dialog')return;
  e.preventDefault();
  guarded(async()=>{
    if(e.target.id==='ask-form'){
      searchNow($('#question').value,$('#method').value);render();
    }else if(e.target.id==='syn-form'){
      const id=Number(e.target.dataset.id),groups=[...state.glossary],terms=$('#syn-terms').value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
      if(id<0)groups.push(terms);else groups[id]=terms;
      await changeGlossary(groups);note('Synonyms saved. Run acceptance again to compare.');
    }else if(e.target.id==='paste'){
      const d={name:$('#paste-name').value.trim(),text:$('#paste-text').value.trim(),group:'Paste text',demo:false};
      if(!d.name||!d.text)throw Error('Enter a document name and text.');
      checkNames([d]);await setDocs([...state.docs,d]);dialog.close();render();note('Document added to the index.');
    }else if(e.target.id==='case-form'){
      const id=Number(e.target.dataset.id),cases=[...state.cases];
      const c={q:$('#case-q').value.trim(),source:$('#case-src').value.trim(),keyword:$('#case-key').value.trim()};
      if(!c.q||(!c.source&&c.keyword))throw Error('Enter a question. Leave the keyword blank for unanswerable questions.');
      if(id<0)cases.push(c);else cases[id]=c;
      await save({cases,report:null});dialog.close();render();
    }
  });
});
listen(document,'input',e=>{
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
listen(document,'change',e=>{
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
      const cases=importCases(await el.files[0].text());if(!cases.length)throw Error('The set contains no questions.');
      await save({cases,report:null});dialog.close();render();note('Imported '+cases.length+'.');
    }
    if(el.id==='threshold'){
      if(el.value===''||!el.checkValidity()){el.reportValidity();return;}
      await save({threshold:el.valueAsNumber});render();
    }
    if(el.id==='method'&&answer!==null){searchNow($('#question').value,el.value);render();}
    if(el.dataset.cost){const cost=readCosts();if(cost)await save({cost});else el.reportValidity();}
  });
});
for(const type of ['dragover','drop'])listen(document,type,e=>{
  if(!e.dataTransfer.types.includes('Files'))return;
  e.preventDefault();
  if(type==='drop'&&route()==='docs')guarded(()=>addFiles([...e.dataTransfer.files]));
});
listen(document,'keydown',e=>{if(e.target.id==='drop'&&['Enter',' '].includes(e.key)){e.preventDefault();addDialog();}});
const stored=localStorage.getItem('shiyanku-theme');
document.documentElement.dataset.theme=stored??(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');
$('#theme').onclick=()=>{
  const t=document.documentElement.dataset.theme==='dark'?'light':'dark';
  document.documentElement.dataset.theme=t;localStorage.setItem('shiyanku-theme',t);
};
listen(window,'hashchange',()=>{if(dialog.open)dialog.close();render();window.scrollTo(0,0);main.focus({preventScroll:true});});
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
}catch{note('Local storage is unavailable. Check browser site-storage settings.');}
render();
$('#offline').textContent=(await offlineReady)?'Offline ready':'Offline cache unavailable';
return async()=>{
  controller.abort();
  await operations;
  clearTimeout(noticeTimer);
};
}
