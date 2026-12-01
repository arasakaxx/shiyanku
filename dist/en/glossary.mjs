import {readCSV} from './csv.mjs';

export {sampleGlossary} from './terms.mjs';

export const normalizeTerm = s=>s.normalize('NFKC').trim().toLowerCase().replace(/[‐‑‒–—−]/g,'-');
export function validateGlossary(groups) {
  const seen=new Set();
  return groups.map((group,i)=>{
    const values=group.map(s=>s.trim());
    if(values.length<2 || values.some(s=>!s))throw Error('Line '+(i+1)+' needs at least two nonempty terms.');
    for(const s of values){
      const key=normalizeTerm(s);
      if(seen.has(key))throw Error('“'+s+'” already appears in the glossary. Keep equivalent terms in one group.');
      seen.add(key);
    }
    return values;
  });
}
export function glossaryCSV(groups){
  return '\uFEFFSynonym group\r\n'+groups.map(g=>g.map(s=>'"'+s.replaceAll('"','""')+'"').join(',')).join('\r\n');
}
export function parseGlossaryCSV(input){
  const [header,...rows]=readCSV(input);
  if(header?.length!==1 || header[0]!=='Synonym group')throw Error('The first row must be Synonym group, followed by one group of terms per row.');
  return validateGlossary(rows.filter(row=>row.some(Boolean)));
}
