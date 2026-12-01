import {readCSV} from './csv.mjs';

export const sampleGlossary = [
  ['客戶','客人','買方'], ['貼裝','打件','SMT'], ['雙面','兩面'], ['接頭','插座','連接器'],
  ['量具','尺'], ['報價','quotation','quote'], ['有效期限','valid','效期'],
  ['識別證','工作證','員工證'], ['置物櫃','櫃子'], ['防靜電','ESD'],
  ['治具','fixture'], ['物料表','BOM','用料清單'], ['齊料','備齊','料齊'],
  ['量產','大貨'], ['工單','製令'], ['回焊','迴焊','reflow']
];

export const normalizeTerm = s=>s.normalize('NFKC').trim().toLowerCase().replace(/[‐‑‒–—−]/g,'-');
export function validateGlossary(groups) {
  const seen=new Set();
  return groups.map((group,i)=>{
    const values=group.map(s=>s.trim());
    if(values.length<2 || values.some(s=>!s))throw Error('第 '+(i+1)+' 組至少需要兩個非空白詞彙。');
    for(const s of values){
      const key=normalizeTerm(s);
      if(seen.has(key))throw Error('「'+s+'」已出現在詞表中，同義詞請放在同一組。');
      seen.add(key);
    }
    return values;
  });
}
export function glossaryCSV(groups){
  return '\uFEFF同義詞組\r\n'+groups.map(g=>g.map(s=>'"'+s.replaceAll('"','""')+'"').join(',')).join('\r\n');
}
export function parseGlossaryCSV(input){
  const [header,...rows]=readCSV(input);
  if(header?.length!==1 || header[0]!=='同義詞組')throw Error('CSV 第一列須為「同義詞組」，之後每列填一組詞彙。');
  return validateGlossary(rows.filter(row=>row.some(Boolean)));
}
