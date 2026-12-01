import {evaluate} from '../engine.mjs';
import {sampleGlossary} from './glossary.mjs';

export const modeNames={bm25:'BM25 only',ngram:'Character n-gram only',hybrid:'Hybrid'};
export const setNames={dev:'Development set',held:'Held-out set',held2:'Second held-out set'};
function compareRuns(previous,current){
  if(!previous)return null;
  return {before:previous.top3,after:current.top3,flips:current.results.flatMap((r,i)=>{
    const prior=previous.results[i];
    if(!r.source || !prior || prior.q!==r.q || Boolean(prior.rank)===Boolean(r.rank))return [];
    return [{q:r.q,before:prior.rank,after:r.rank}];
  })};
}
export function assess(state){
  const active=state.glossary.length?'on':'off';
  const glossary=state.glossary.length?state.glossary:(state.demoLoaded?sampleGlossary:[]);
  const sets={},changes={};
  for(const [key,cases] of Object.entries({dev:state.cases,held:state.demoLoaded?state.held:[],held2:state.demoLoaded?(state.held2||[]):[]})){
    if(!cases.length)continue;
    const pair={};
    for(const [config,terms] of [['off',[]],['on',glossary]]){
      if(config==='on'&&!terms.length)continue;
      pair[config]=Object.fromEntries(Object.keys(modeNames).map(m=>[m,evaluate(state.index,cases,m,terms)]));
    }
    sets[key]=pair;
    const prior=state.report;
    changes[key]=compareRuns(prior?.sets[key]?.[prior.active].hybrid,pair[active].hybrid);
  }
  return {date:new Date().toISOString(),docs:state.docs.length,rows:state.index.rows.length,active,glossary,sets,changes,
    glossaryName:active==='on'?'Local glossary':'Sample glossary preview',demo:state.demoLoaded};
}
