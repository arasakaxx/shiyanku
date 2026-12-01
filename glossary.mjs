import {readCSV} from './csv.mjs';

export {sampleGlossary} from './terms.mjs';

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
