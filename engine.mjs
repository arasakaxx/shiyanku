export const rankingSettings=Object.freeze({
  bigramSize:2, trigramSize:3, maxPassageLength:500, k1:1.2, b:0.75, metadataWeight:0.32, characterWeight:0.12,
  hybridBm25Weight:0.55, majority:0.5, depth:3
});
const {bigramSize,trigramSize,maxPassageLength,k1,b,metadataWeight,characterWeight,hybridBm25Weight,majority,depth}=rankingSettings;
export const fold = text => text.normalize('NFKC').toLowerCase().replace(/[‐‑‒–—−]/g, '-');
const runs = /[\p{Script=Han}]+|[\p{L}\p{N}]+(?:[-_.][\p{L}\p{N}]+)*/gu;
function units(text) {
  // Latin runs stop at Han boundaries even when there is no space.
  return fold(text).replace(/(\p{Script=Han}+)/gu, ' $1 ').match(runs) ?? [];
}
const windows = (chars, n) => chars.slice(n - 1).map((_, i) => chars.slice(i,i+n).join(''));
export function tokens(text) {
  return units(text).flatMap(unit => {
    const chars = [...unit];
    if (/\p{Script=Han}/u.test(unit)) return chars.length < bigramSize ? chars : windows(chars,bigramSize);
    return [unit];
  });
}
export function grams(text) {
  return units(text).flatMap(unit => {
    const chars = [...unit];
    return /^\d+(?:\.\d+)?$/.test(unit) ? [unit] : chars.length === 1 ? chars : [...windows(chars,bigramSize), ...windows(chars,trigramSize)];
  });
}
function counts(values) {
  const map = new Map();
  for (const v of values) map.set(v,(map.get(v) ?? 0)+1);
  return map;
}
export function chunk(doc) {
  if(/\.csv$/i.test(doc.name)){
    const lines=doc.text.replace(/\r\n?/g,'\n').split('\n'), rows=[];
    let quoted=false, start=0;
    for(const [i,line] of lines.entries()){
      for(const ch of line)if(ch==='"')quoted=!quoted;
      if(quoted && i+1<lines.length)continue;
      const text=lines.slice(start,i+1).join('\n').trim();
      if(text)rows.push({name:doc.name,start:start+1,end:i+1,text});
      start=i+1;
    }
    return rows;
  }
  const chunks = [];
  const lines = doc.text.replace(/\r\n?/g,'\n').split('\n');
  let buffer = '', start = 1, end = 1;
  function flush() {
    if (buffer.trim()) chunks.push({name:doc.name, start, end, text:buffer.trim()});
    buffer = '';
  }
  for (const [i,line] of lines.entries()) {
    if (!line.trim()) { flush(); continue; }
    if (buffer.length + line.length > maxPassageLength) flush();
    const chars=[...line];
    for (let off=0; off<chars.length; off+=maxPassageLength) {
      if (!buffer) start = i+1;
      end = i+1;
      buffer += (buffer ? '\n' : '') + chars.slice(off,off+maxPassageLength).join('');
      if (off+maxPassageLength < chars.length) flush();
    }
  }
  flush();
  return chunks;
}
export function bm25(freq, df, n, length, average) {
  const idf = Math.log1p((n-df+0.5)/(df+0.5));
  return idf * freq * (k1+1) / (freq+k1*((1-b)+b*length/average));
}
export function cosine(a, b, normA = magnitude(a), normB = magnitude(b)) {
  if (!normA || !normB) return 0;
  let dot=0;
  for (const [k,v] of a) dot += v*(b.get(k) ?? 0);
  return dot/(normA*normB);
}
function magnitude(vector) {
  let sum=0;
  for (const value of vector.values()) sum+=value*value;
  return Math.sqrt(sum);
}
function vector(count, df, n) {
  return new Map([...count].map(([k,f]) => [k,(1+Math.log(f))*(1+Math.log((n+1)/((df.get(k)??0)+1)))]));
}
export function median(values) {
  const a = [...values].sort((x,y)=>x-y), m = Math.floor(a.length/2);
  return a.length ? (a[m]+a[Math.floor((a.length-1)/2)])/2 : 0;
}
export function metrics(ranks) {
  const n = ranks.length || 1;
  return {top1:ranks.filter(r=>r===1).length/n,top3:ranks.filter(r=>r>=1&&r<=depth).length/n,
    mrr:ranks.reduce((sum,r)=>sum+(r>=1&&r<=depth?1/r:0),0)/n};
}
export function evaluate(index, cases, mode, glossary=[], clock=()=>performance.now()) {
  const results = cases.map(c => {
    const t=clock(), hits=retrieve(index,c.q,mode,glossary), ms=clock()-t;
    const rank = c.source ? hits.findIndex(h=>h.name===c.source && fold(h.text).includes(fold(c.keyword)))+1 : null;
    return {...c,rank,level:confidence(hits),ms,hits:hits.map(h=>({name:h.name,start:h.start,end:h.end,text:h.text,score:h.score}))};
  });
  const answerable=results.filter(r=>r.source), unknown=results.filter(r=>!r.source);
  const tally=rows=>Object.fromEntries(['found','possible','none'].map(k=>[k,rows.filter(r=>r.level===k).length]));
  const labels={answerable:tally(answerable),unknown:tally(unknown)};
  return {...metrics(answerable.map(r=>r.rank)),answerable:answerable.length,unknown:unknown.length,labels,
    refused:labels.answerable.none,falseAnswers:labels.unknown.found,median:median(results.map(r=>r.ms)),results};
}
export function indexBytes(index) {
  return new TextEncoder().encode(JSON.stringify(index,(_,v)=>v instanceof Map ? [...v] : v)).length;
}

const digits='零一二三四五六七八九';
const powers={十:10,百:100,千:1000};
export function normalizeNumbers(text){
  return fold(text).replace(/[零〇一二兩三四五六七八九十百千萬]+/gu,(original,offset,input)=>{
    const s=original.replaceAll('兩','二').replaceAll('〇','零');
    // Preserve ordinary words such as 一般、一起、兩面.
    if(s.length===1 && '一二'.includes(s) && input!==original &&
      !/^[個片件張天日週年月台包箱次人秒分時小公元組站套盤盎層至到以]/u.test(input.slice(offset+original.length)))return original;
    if(!/[十百千萬]/u.test(s))return [...s].map(c=>digits.indexOf(c)).join('');
    let total=0,section=0,pending=0;
    for(const c of s){
      if(c==='萬'){total+=(section+pending||1)*10000;section=0;pending=0;}
      else if(powers[c]){section+=(pending||1)*powers[c];pending=0;}
      else pending=digits.indexOf(c);
    }
    return String(total+section+pending);
  });
}

const quantityUnits='片|件|張|箱|包|盤|套|個|台|次|人|組|公斤|公尺|小時|分鐘|工作天|天|元';
const amount='(\\d+(?:\\.\\d+)?)', unit='\\s*('+quantityUnits+')?';
const intervals=new RegExp(amount+unit+'\\s*(?:至|到|~|～|–|-)\\s*'+amount+unit,'gu');
const postfix=new RegExp(amount+unit+'\\s*(以上|以下|以內)','gu');
const prefix=new RegExp('(未滿|少於|小於|超過|大於|至少|最多|不超過)\\s*'+amount+unit,'gu');
export function ranges(text){
  const s=normalizeNumbers(text), found=[];
  for(const m of s.matchAll(intervals)){
    if(!m[2]&&!m[4] && /[a-z_-]/i.test(s[m.index-1]??''))continue;
    found.push({min:+m[1],max:+m[3],unit:m[4]||m[2]||'',includeMin:true,includeMax:true});
  }
  for(const m of s.matchAll(postfix)){
    const lower=m[3]==='以上';
    found.push({min:lower?+m[1]:null,max:lower?null:+m[1],includeMin:true,includeMax:true,unit:m[2]||''});
  }
  for(const m of s.matchAll(prefix)){
    const lower=['超過','大於','至少'].includes(m[1]);
    found.push({min:lower?+m[2]:null,max:lower?null:+m[2],includeMin:m[1]==='至少',includeMax:['最多','不超過'].includes(m[1]),unit:m[3]||''});
  }
  return found;
}
const stopEN=new Set('a an the how long many much often is are am was were will would can could should shall do does did what when which who whom where why of in on at to from for by with and or it i we our my this that please me you'.split(' '));
const questionWords=/怎麼辦|什麼時候|為什麼|可不可以|怎麼樣|要不要|是不是|能不能|有沒有|多久|多長|幾個|多少|什麼|怎麼|如何|哪天|何時|哪裡|哪些|哪個|哪位|可以|請問|請教|需要|幾|誰|嗎|呢|的|了/gu;
const stopZH=new Set('是 在 有 要 和 與 從 後 時 把 將 能 可 我 我們 你 請 到 就 又 還 會 去 才 先 給 跟 得 之'.split(' '));
const segmenter=new Intl.Segmenter('zh-Hant',{granularity:'word'});
function meaningful(s){
  return units(s.replace(questionWords,' ')).flatMap(run=>{
    if(!/\p{Script=Han}/u.test(run))return stopEN.has(run)?[]:[run];
    const words=[];
    let singles='';
    function flush(){if(singles)words.push(singles);singles='';}
    for(const {segment} of segmenter.segment(run)){
      if(stopZH.has(segment)){flush();continue;}
      if(segment.length===1)singles+=segment;
      else{flush();words.push(segment);}
    }
    flush();return words;
  });
}
function fieldCounts(text,meta,tokenize){
  const body=counts(tokenize(text));
  for(const [k,f] of counts(tokenize(meta)))body.set(k,(body.get(k)||0)+metadataWeight*f);
  return body;
}
function charTokens(s){return [...s.matchAll(/\p{Script=Han}/gu)].map(m=>'~'+m[0]);}
function lexicalTokens(s){
  const wholeWords=units(s).filter(unit=>/\p{Script=Han}/u.test(unit)).flatMap(unit=>
    [...segmenter.segment(unit)].map(x=>x.segment).filter(word=>word.length>bigramSize));
  return [...tokens(s),...wholeWords];
}
function wordTokens(s){return [...lexicalTokens(s),...charTokens(s)];}
export function buildIndex(docs){
  const df=new Map(),gramDf=new Map(),rows=[];
  for(const doc of docs){
    const parts=chunk(doc), csv=/\.csv$/i.test(doc.name);
    const title=doc.name.replace(/\.[^.]+$/,'');
    for(const [i,p] of parts.entries()){
      if(csv && i===0)continue;
      const header=csv?parts[0].text:'';
      const body=normalizeNumbers(p.text), meta=normalizeNumbers([title,doc.group,header].filter(Boolean).join(' '));
      const tf=fieldCounts(body,meta,wordTokens),g=fieldCounts(body,meta,grams);
      for(const [k,f] of fieldCounts(body,meta,charTokens))g.set(k,characterWeight*f);
      for(const k of tf.keys())df.set(k,1+(df.get(k)||0));
      for(const k of g.keys())gramDf.set(k,1+(gramDf.get(k)||0));
      rows.push({...p,body,meta,header,tf,g,length:[...tf.values()].reduce((a,b)=>a+b,0),ranges:ranges(p.text)});
    }
  }
  for(const r of rows){
    // Sublinear TF above 1, fractional field weights below 1.
    for(const [k,f] of r.g)r.g.set(k,(f<1?f:1+Math.log(f))*(1+Math.log((rows.length+1)/(gramDf.get(k)+1))));
    r.norm=magnitude(r.g);
  }
  return {version:3,rows,df,gramDf,average:rows.reduce((a,r)=>a+r.length,0)/(rows.length||1)||1};
}
export function contextWindow(index,id){
  const row=index.rows[id];
  return row?[id-1,id+1].filter(i=>index.rows[i]?.name===row.name).map(i=>index.rows[i]):[];
}
function contains(text,term){
  if(/^[a-z0-9]/i.test(term)||/[a-z0-9]$/i.test(term)){
    let i=text.indexOf(term);
    while(i>=0){
      if((!/^\w/.test(term)||!/[\w-]$|\w\.$/.test(text.slice(Math.max(0,i-2),i))) &&
        (!/\w$/.test(term)||!/^([\w-]|\.\w)/.test(text.slice(i+term.length,i+term.length+2))))return true;
      i=text.indexOf(term,i+1);
    }
    return false;
  }
  return text.includes(term);
}
function queryParts(query,glossary){
  const s=normalizeNumbers(query);
  const aliases=glossary.flatMap(group=>group.map(term=>({term:normalizeNumbers(term),group}))).sort((a,b)=>b.term.length-a.term.length);
  const parts=[];
  const pattern=aliases.length?new RegExp(aliases.map(({term})=>{
    const safe=term.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    return (/^\w/.test(term)?'(?<![\\w-])(?<!\\w\\.)':'')+safe+(/\w$/.test(term)?'(?![\\w-]|\\.\\w)':'');
  }).join('|'),'gu'):null;
  function plain(fragment){parts.push(...meaningful(fragment).map(term=>({term,forms:[term]})));}
  let last=0;
  for(const match of pattern?s.matchAll(pattern):[]){
    plain(s.slice(last,match.index));
    const term=match[0], group=aliases.find(a=>a.term===term).group;
    parts.push({term,forms:[...new Set([term,...group.map(normalizeNumbers)])]});
    last=match.index+term.length;
  }
  plain(s.slice(last));
  const quantities=new Map();
  for(const m of s.matchAll(new RegExp('(?<![a-z0-9._-])'+amount+'(?![a-z0-9._-])'+unit,'gu')))quantities.set(m[1],m[2]||'');
  return [...new Map(parts.map(p=>[p.term,p])).values()].map(p=>({...p,unit:quantities.get(p.term)}));
}
function inRange(value,unit,r){
  return (!unit||!r.unit||unit===r.unit) &&
    (r.min===null||value>r.min||(r.includeMin&&value===r.min)) &&
    (r.max===null||value<r.max||(r.includeMax&&value===r.max));
}
// Score all positive matches. Coverage is computed only for the returned passages.
function prepareQuery(index,parts){
  const words=new Map(), charGrams=new Set();
  for(const form of new Set(parts.flatMap(p=>p.forms))){
    for(const k of lexicalTokens(form))words.set(k,1);
    for(const k of grams(form))charGrams.add(k);
    for(const k of charTokens(form)){words.set(k,characterWeight);charGrams.add(k);}
  }
  const n=index.rows.length;
  const terms=[...words].map(([key,weight])=>({key,weight,df:index.df.get(key)||0}));
  const qv=vector(counts(charGrams),index.gramDf,n);
  for(const [k,v] of qv)if(k.startsWith('~'))qv.set(k,characterWeight*v);
  const numeric=parts.filter(p=>p.unit!==undefined).map(p=>{
    const ids=new Set(index.rows.flatMap((r,i)=>r.ranges.some(band=>inRange(+p.term,p.unit,band))?[i]:[]));
    return {term:p.term,ids,idf:1+Math.log((n+1)/(ids.size+1))};
  }).filter(p=>p.ids.size);
  const mass=[...terms.map(t=>[t.df,t.weight]),...numeric.map(p=>[p.ids.size,1])]
    .reduce((sum,[df,w])=>sum+w*bm25(1,df,n,index.average,index.average),0);
  return {terms,qv,numeric,mass,norm:magnitude(qv)**2+numeric.reduce((sum,p)=>sum+p.idf**2,0)};
}
function lexicalScore(row,index,q,matched){
  const contribution=(f,df)=>bm25(f,df,index.rows.length,row.length,index.average);
  let raw=0;
  for(const {key,df,weight} of q.terms){
    const tf=row.tf.get(key);
    if(tf)raw+=weight*contribution(tf,df);
  }
  for(const range of matched)raw+=contribution(1,range.ids.size);
  return raw/(raw+q.mass||1);
}
function characterScore(row,q,matched){
  let dot=0;
  for(const [k,v] of q.qv)dot+=v*(row.g.get(k)||0);
  // A matching quantity interval supplies one additional shared TF-IDF dimension.
  const extra=matched.reduce((sum,p)=>sum+p.idf**2,0);
  return (dot+extra)/(Math.sqrt(q.norm*(row.norm**2+extra))||1);
}
function evidence(row,parts,matched){
  let covered=0;
  const applied=[];
  for(const p of parts){
    const form=p.forms.find(f=>contains(row.body,f)||contains(row.meta,f));
    if(form||matched.some(r=>r.term===p.term))covered++;
    if(form && form!==p.term)applied.push({from:p.term,to:form});
  }
  return {coverage:covered/parts.length,applied,rangeMatches:matched.length};
}
export function confidence(hits){
  if(!hits.length)return 'none';
  return hits[0].coverage>majority?'found':'possible';
}
export function isFailure(result){
  return result.source?result.rank===0:result.level==='found';
}
export function retrieve(index,query,mode='hybrid',glossary=[]){
  const parts=queryParts(query,glossary);
  if(!parts.length||!index.rows.length)return [];
  const q=prepareQuery(index,parts),hits=[];
  for(const [id,row] of index.rows.entries()){
    const matched=q.numeric.filter(p=>p.ids.has(id));
    const bm=mode==='ngram'?0:lexicalScore(row,index,q,matched);
    const ng=mode==='bm25'?0:characterScore(row,q,matched);
    const score=mode==='bm25'?bm:mode==='ngram'?ng:hybridBm25Weight*bm+(1-hybridBm25Weight)*ng;
    if(score>0)hits.push({id,bm,ng,score,matched});
  }
  return hits.sort((a,b)=>b.score-a.score||a.id-b.id).slice(0,depth).map(({matched,...hit})=>{
    const row=index.rows[hit.id],{name,text,start,end,header}=row;
    return {...hit,name,text,start,end,header,...evidence(row,parts,matched)};
  });
}
