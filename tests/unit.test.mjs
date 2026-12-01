import test from 'node:test';
import assert from 'node:assert/strict';
import {fold,tokens,grams,chunk,bm25,cosine,buildIndex,retrieve,metrics,evaluate,median,confidence,isFailure,rankingSettings,normalizeNumbers,contextWindow,ranges} from '../src/engine.mjs';
import {exportCases,importCases,readCSV} from '../src/csv.mjs';
import {glossaryCSV,parseGlossaryCSV,sampleGlossary,validateGlossary} from '../src/glossary.mjs';
import {sampleDocs,sampleCases} from '../src/sample.mjs';
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,`${a} ≠ ${b}`);
test('繁體雙字、片段與標點邊界',()=>{
  assert.deepEqual(tokens('電路板，板厚。銅'),['電路','路板','板厚','銅']);
  assert.deepEqual(grams('電路板'),['電路','路板','電路板']);
});
test('全半形、中英相鄰、料號及小數',()=>{
  assert.deepEqual(tokens('板材ＦＲ－４厚度１．６mm，FT‑220_AB'),['板材','fr-4','厚度','1.6mm','ft-220_ab']);
  assert.equal(fold('ＣＹ－２４１'),'cy-241');
});
test('BM25 手算 IDF 與長度懲罰',()=>{
  // N=3, df=1 -> ln(8/3); f=2 and length=2*avg -> 4.4/(2+2.1).
  near(bm25(2,1,3,4,2),Math.log(8/3)*4.4/4.1);
  const idx=buildIndex([{name:'甲',text:'red red'},{name:'乙',text:'blue blue'}]);
  const hit=retrieve(idx,'red','bm25')[0],r=idx.rows[hit.id];
  const raw=bm25(2,1,2,r.length,idx.average),mass=bm25(1,1,2,idx.average,idx.average);
  near(hit.score,raw/(raw+mass));
});
test('餘弦手算與 n-gram 的 TF-IDF 權重',()=>{
  near(cosine(new Map([['x',3],['y',4]]),new Map([['x',1]])),.6);
  const idx=buildIndex([{name:'',text:'abc ab'},{name:'',text:'ab'}]);
  const idf=1+Math.log(3/2),tf=1+Math.log(2);
  near(retrieve(idx,'ab','ngram').find(h=>h.text==='abc ab').score,tf/Math.sqrt(tf**2+2*idf**2));
});
test('透明加權與稀少交集、無交集與空查詢',()=>{
  const idx=buildIndex([{name:'甲',text:'alpha beta red board'}]);
  const [r]=retrieve(idx,'alpha'); near(r.score,.55*r.bm+.45*r.ng);
  assert.deepEqual(retrieve(idx,',,, '),[]);
  assert.deepEqual(retrieve(idx,'天氣預報'),[]);
  const q='alpha '+Array.from({length:80},(_,i)=>'xyzcode'+i).join(' ');
  assert.equal(confidence(retrieve(idx,q)),'possible');
});
test('命中率及截至第三名的 MRR 手算',()=>{
  assert.deepEqual(metrics([1,2,3,0]),{top1:.25,top3:.75,mrr:(1+.5+1/3)/4});
  assert.deepEqual(metrics([]),{top1:0,top3:0,mrr:0});
  assert.equal(median([0,3,1,2]),1.5);
});
test('無答案題計分，來源與關鍵字須在同段',()=>{
  const idx=buildIndex([{name:'規格',text:'板材厚度 1.6mm。\n\n存放在架上。'}]);
  const cases=[{q:'板材厚度',source:'規格',keyword:'１．６'},{q:'板材厚度',source:'規格',keyword:'存放'},
    {q:'香蕉',source:'',keyword:''},{q:'板材厚度',source:'',keyword:''}];
  assert.deepEqual(evaluate(idx,cases,'hybrid').results.map(r=>r.rank),[1,0,null,null]);
});
test('CSV 往返含 BOM、逗號、引號、換行及空來源',()=>{
  const rows=[{q:'如何,修改"版本"？\n第二行',source:'甲,乙',keyword:'"板"'},{q:'未知',source:'',keyword:''}];
  assert.deepEqual(importCases(exportCases(rows)),rows);
  assert.deepEqual(readCSV('a,b\r\n"c""d",e\r\n'),[['a','b'],['c"d','e']]);
  assert.throws(()=>importCases('a,b\n1,2'));assert.throws(()=>readCSV('"甲'));
});
test('分段保留原始行號與長行內容',()=>{
  const text='甲\n乙\n\n'+'長'.repeat(1100);
  const chunks=chunk({name:'x.txt',text});
  assert.deepEqual(chunks.map(c=>[c.start,c.end]),[[1,2],[4,4],[4,4],[4,4]]);
  assert.equal(chunks.slice(1).map(c=>c.text).join(''),'長'.repeat(1100));
});
test('題庫來源與預期關鍵字可追溯',()=>{
  assert.equal(sampleDocs.length,31);assert.equal(sampleCases.length,40);
  for(const c of sampleCases.filter(c=>c.source))assert.ok(sampleDocs.find(d=>d.name===c.source)?.text.includes(c.keyword),c.q);
});

test('疑問詞與虛詞不壓低證據；單字仍可找到複合詞',()=>{
  const idx=buildIndex([{name:'設備.md',text:'烘箱底部使用刷具擦拭。'},{name:'工具.md',text:'calibration is required.'}]);
  for(const q of ['烘箱多久擦一次','請問烘箱怎麼擦','烘箱要如何擦呢'])assert.equal(retrieve(idx,q)[0].name,'設備.md',q);
  for(const q of ['What is calibration?','How often is the calibration?','calibration'])assert.equal(retrieve(idx,q)[0].name,'工具.md',q);
  for(const q of ['什麼時候','how long is it','可以嗎'])assert.deepEqual(retrieve(idx,q),[]);
});
test('中阿數字、全形數字與料號',()=>{
  for(const [value,num] of [['六百','600'],['一千八百','1800'],['十四','14'],['兩千零八','2008'],['二〇二六','2026'],['三萬五千','35000'],['９９９','999']])assert.equal(normalizeNumbers(value),num);
  assert.equal(normalizeNumbers('一般用 FT-220'),'一般用 ft-220');
});
test('閉區間、開放端點與單位；級距皆可供三種檢索排序',()=>{
  const idx=buildIndex([{name:'分級.csv',text:'規格,訂購量,每件金額\n甲種,未滿一百片,79\n甲種,100 至 499 片,60\n甲種,500 片以上,41'}]);
  for(const m of ['bm25','ngram','hybrid'])for(const [q,price] of [['甲種 九十九片','79'],['甲種 100片','60'],['甲種 499片','60'],['甲種 六百片','41'],['甲種 五百片','41']]){
    const [hit]=retrieve(idx,q,m);assert.ok(hit.text.endsWith(price),q);assert.equal(hit.rangeMatches,1);
  }
  const prose=buildIndex([{name:'領用.md',text:'超過八箱須由主管核可。'}]);
  assert.equal(retrieve(prose,'九箱')[0].rangeMatches,1);
  assert.ok(!retrieve(prose,'八箱').some(h=>h.rangeMatches));
  assert.ok(!retrieve(prose,'九台').some(h=>h.rangeMatches));
  assert.equal(ranges('最多十二件')[0].max,12);
});
test('詞組雙向、多對一、混合語文與完整料號邊界',()=>{
  const group=[['探棒','探針','probe'],['量測','measure']];
  for(const [q,body,from,to] of [['探棒','探針須歸零','探棒','探針'],['probe','用探棒複查','probe','探棒'],['探針','Use a probe.','探針','probe'],['measure','量測完成','measure','量測']]){
    const idx=buildIndex([{name:'作業.md',text:body}]);
    for(const mode of ['bm25','ngram','hybrid'])assert.deepEqual(retrieve(idx,q,mode,group)[0].applied,[{from,to}]);
  }
  const idx=buildIndex([{name:'設備.md',text:'探針校正'}]);
  for(const q of ['probe-99','microprobe'])assert.deepEqual(retrieve(idx,q,'hybrid',group),[]);
});
test('同義詞 CSV 保留逗號與引號，阻止跨組歧義',()=>{
  const g=[['零,件','部"件'],['備品','spare part']];
  assert.deepEqual(parseGlossaryCSV(glossaryCSV(g)),g);
  for(const bad of [[['單字']],[['板','板']],[['甲','ＦＲ'],['fr','乙']]])assert.throws(()=>validateGlossary(bad));
  assert.deepEqual(validateGlossary(sampleGlossary),sampleGlossary);
});
test('標題、分類與跨行 CSV 表頭次要計分；前後文不跨文件',()=>{
  const idx=buildIndex([{name:'爐道.md',group:'焊接',text:'開線檢查。\n\n確認位置。\n\n交班。'},
    {name:'貨架.csv',group:'倉儲',text:'標籤,儲位\n甲,"北庫\n一樓"\n乙,南庫'}]);
  for(const [q,doc] of [['爐道','爐道.md'],['焊接','爐道.md'],['儲位','貨架.csv']])assert.equal(retrieve(idx,q)[0].name,doc);
  assert.deepEqual(contextWindow(idx,1).map(r=>r.text),['開線檢查。','交班。']);
  assert.deepEqual(contextWindow(idx,2).map(r=>r.text),['確認位置。']);
  assert.deepEqual(contextWindow(idx,3).map(r=>r.text),['乙,南庫']);
  assert.deepEqual(idx.rows.slice(3).map(r=>[r.start,r.end,r.header]),[[2,3,'標籤,儲位'],[4,4,'標籤,儲位']]);
});
test('三種信心與排名獨立，半數或單一回退都保留候選',()=>{
  const idx=buildIndex([{name:'條文',text:'solder flux inspection 校準'}]);
  for(const mode of ['ngram','bm25','hybrid']){
    for(const q of ['what is solder flux?','flux inspection glue','請問校準'])assert.equal(confidence(retrieve(idx,q,mode)),'found',q);
    for(const q of ['flux xyz','flux xyz zzz','準繩']){const hits=retrieve(idx,q,mode);assert.equal(confidence(hits),'possible',q);assert.equal(hits[0].name,'條文');}
    for(const q of ['ζζζ','霧虹','what is it'])assert.equal(confidence(retrieve(idx,q,mode)),'none',q);
  }
});
test('排名分母只計有答案題，三類信心在兩種題目各自計數',()=>{
  const idx=buildIndex([{name:'one',text:'solder flux inspection'}]);
  const cases=[['flux','one'],['flux xyz','one'],['ζζ','one'],['solder','two'],['ζζ',''],['flux xyz',''],['flux','']].map(([q,source])=>({q,source,keyword:''}));
  const r=evaluate(idx,cases,'hybrid');
  assert.deepEqual(r.results.map(row=>row.rank),[1,1,0,0,null,null,null]);
  assert.deepEqual(r.labels,{answerable:{found:2,possible:1,none:1},unknown:{found:1,possible:1,none:1}});
  assert.equal(r.answerable,4);assert.equal(r.unknown,3);assert.equal(r.refused,1);assert.equal(r.falseAnswers,1);
  near(r.top1,.5);near(r.top3,.5);near(r.mrr,.5);
  assert.deepEqual(r.results.map(isFailure),[false,false,true,true,false,false,true]);
  const empty=evaluate(idx,cases.slice(-3),'hybrid');assert.equal(empty.answerable,0);assert.equal(empty.top3,0);
});
test('英文完整詞與近似字串的兩條排序路徑，字元匹配也能單獨入榜',()=>{
  const idx=buildIndex([{name:'A',text:'supplier calibration'},{name:'B',text:'supplies calibrations'}]);
  for(const q of ['supplier','calibration']){
    assert.deepEqual(retrieve(idx,q,'bm25').map(r=>r.name),['A']);
    assert.deepEqual(retrieve(idx,q,'ngram').map(r=>r.name),['A','B']);
    assert.equal(retrieve(idx,q,'hybrid').length,2);
  }
});
test('命名權重、字元回退、表頭折算與前三段上限',()=>{
  assert.deepEqual(rankingSettings,{bigramSize:2,trigramSize:3,maxPassageLength:500,k1:1.2,b:.75,metadataWeight:.32,characterWeight:.12,hybridBm25Weight:.55,majority:.5,depth:3});
  const idx=buildIndex([{name:'校準.md',text:'量測。\n\n量測。\n\n量測。\n\n量測。'}]);
  near(idx.rows[0].tf.get('校準'),rankingSettings.metadataWeight);
  near(idx.rows[0].g.get('~量'),rankingSettings.characterWeight);
  assert.equal(retrieve(idx,'量測').length,rankingSettings.depth);
  assert.deepEqual(grams('1200'),['1200']);
});

test('示範集結構、兩份表格、標註與保留題分布',async()=>{
  const {heldoutCases}=await import('../src/heldout.mjs');
  assert.equal(heldoutCases.length,30);
  assert.equal(heldoutCases.filter(c=>!c.source).length,4);
  assert.equal(new Set([...sampleCases,...heldoutCases].map(c=>c.q)).size,70);
  for(const c of heldoutCases.filter(c=>c.source))assert.ok(sampleDocs.find(d=>d.name===c.source)?.text.includes(c.keyword),c.q);
  assert.equal(sampleDocs.filter(d=>d.name.endsWith('.csv')).length,2);
  for(const d of sampleDocs.filter(d=>!d.name.endsWith('.csv')))assert.ok(chunk(d).length>=4&&chunk(d).length<=8,d.name);
  assert.ok(buildIndex(sampleDocs).rows.length>=150);
});
test('驗收快照分開詞表試算與本機設定，逐題記錄改善及退步',async()=>{
  const {assess}=await import('../src/assessment.mjs');
  const c={q:'spare',source:'工具',keyword:'備品'},idx=buildIndex([{name:'工具',text:'備品登記'}]);
  const state={docs:[{}],index:idx,demoLoaded:true,held:[c],cases:[c],glossary:[]};
  const off=assess(state);
  assert.equal(off.active,'off');assert.equal(off.sets.dev.off.hybrid.refused,1);
  const on=assess({...state,report:off,glossary:[['spare','備品']]});
  for(const key of ['dev','held']){
    assert.equal(Object.keys(on.sets[key].on).length,3);
    assert.deepEqual(on.changes[key],{before:0,after:1,flips:[{q:'spare',before:0,after:1}]});
  }
  assert.equal(assess({...state,report:on}).changes.dev.flips[0].after,0);
});

test('第二版保留題的數量、來源、關鍵字與題目獨立性',async()=>{
  const {heldoutCases}=await import('../src/heldout.mjs');
  const {heldoutV2}=await import('../src/heldout-v2.mjs');
  assert.equal(heldoutV2.length,30);assert.equal(heldoutV2.filter(c=>!c.source).length,4);
  assert.equal(new Set([...sampleCases,...heldoutCases,...heldoutV2].map(c=>fold(c.q))).size,100);
  for(const c of heldoutV2.filter(c=>c.source))assert.ok(sampleDocs.find(d=>d.name===c.source)?.text.includes(c.keyword),c.q);
});
