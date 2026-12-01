import test from 'node:test';
import assert from 'node:assert/strict';
import {languageFor} from '../src/language.mjs';
import {sampleDocs,sampleCases} from '../src/en/sample.mjs';
import {sampleGlossary} from '../src/en/terms.mjs';
import {heldoutCases} from '../src/en/heldout.mjs';
import {buildIndex,evaluate,tokens,retrieve} from '../src/engine.mjs';

test('language override, remembered choice and browser fallback',()=>{
  for(const [forced,saved,browser,want] of [
    ['en','zh','zh-Hant','en'],['zh','en','de','zh'],[null,'en','zh-CN','en'],
    ['bad','zh','fr','zh'],[null,'invalid','ZH-hk','zh'],[null,null,'zh','zh'],
    [null,null,'en-GB','en'],[null,null,'ja-JP','en']])assert.equal(languageFor(forced,saved,browser),want);
});
test('English uses the existing normalization, intact part codes and bidirectional glossary',()=>{
  assert.deepEqual(tokens('Fixture ＦＸ－８１, 1.2 mm'),['fixture','fx-81','1.2','mm']);
  const i=buildIndex([{name:'Test.md',text:'Use the reference coupon after repair.'}]);
  assert.deepEqual(retrieve(i,'golden board','bm25',sampleGlossary)[0].applied,[{from:'golden board',to:'reference coupon'}]);
});
test('English sample has 29 original four-paragraph procedures and two tables with traceable labels',()=>{
  assert.equal(sampleDocs.length,31);assert.equal(sampleDocs.filter(d=>d.name.endsWith('.csv')).length,2);
  for(const d of sampleDocs.filter(d=>d.name.endsWith('.md')))assert.equal(d.text.split('\n\n').length,4);
  assert.equal(sampleGlossary.length,16);assert.equal(sampleCases.length,40);assert.equal(heldoutCases.length,30);
  assert.equal(new Set([...sampleCases,...heldoutCases].map(c=>c.q)).size,70);
  for(const cases of [sampleCases,heldoutCases]){
    assert.equal(cases.filter(c=>!c.source).length,4);
    for(const c of cases.filter(c=>c.source))assert.ok(sampleDocs.find(d=>d.name===c.source).text.toLowerCase().includes(c.keyword.toLowerCase()));
  }
});
test('English evaluation tables reproduce frozen outcomes across both sets, glossary settings and methods',()=>{
  const index=buildIndex(sampleDocs);
  // Counts are the accepted top-one hits, top-three hits and found/possible/none labels.
  const golden=[
    [29,33,23,13,0,2,2,0],[27,31,21,15,0,0,4,0],[29,32,22,14,0,0,4,0],
    [32,35,25,11,0,2,2,0],[29,33,23,13,0,0,4,0],[31,34,24,12,0,0,4,0],
    [15,20,2,24,0,0,4,0],[16,21,2,24,0,0,4,0],[17,22,2,24,0,0,4,0],
    [15,20,2,24,0,0,4,0],[16,21,2,24,0,0,4,0],[17,22,2,24,0,0,4,0]
  ];
  let row=0;
  for(const cases of [sampleCases,heldoutCases])for(const glossary of [[],sampleGlossary])for(const mode of ['bm25','ngram','hybrid']){
    const r=evaluate(index,cases,mode,glossary),a=r.labels.answerable,u=r.labels.unknown;
    assert.deepEqual([Math.round(r.top1*r.answerable),Math.round(r.top3*r.answerable),a.found,a.possible,a.none,u.none,u.possible,u.found],golden[row++]);
  }
});
