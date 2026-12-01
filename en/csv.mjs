export function readCSV(input) {
  const rows=[], s=input.replace(/^\uFEFF/,'');
  let row=[], value='', quoted=false, closed=false;
  function field() { row.push(value); value=''; closed=false; }
  function line() { field(); rows.push(row); row=[]; }
  for (let i=0;i<s.length;i++) {
    const c=s[i];
    if (quoted) {
      if (c!=='"') value+=c;
      else if (s[i+1]==='"') {value+='"'; i++;}
      else {quoted=false; closed=true;}
    } else if (c===',') field();
    else if (c==='\n'||c==='\r') {if(c==='\r'&&s[i+1]==='\n') i++; line();}
    else if (c==='"'&&!value&&!closed) quoted=true;
    else if (c==='"'||closed) throw Error('Invalid CSV quotation marks.');
    else value+=c;
  }
  if (quoted) throw Error('A quoted CSV field was left open.');
  if (row.length || value || closed) line();
  return rows;
}
const headers=['Question','Expected source','Expected keyword'];
export function exportCases(cases) {
  return '\uFEFF'+[headers,...cases.map(c=>[c.q,c.source,c.keyword])].map(row=>row.map(v=>'"'+v.replaceAll('"','""')+'"').join(',')).join('\r\n');
}
export function importCases(text) {
  const [head,...rows]=readCSV(text);
  if (!head || head.join('|')!==headers.join('|')) throw Error('The first CSV row must be Question,Expected source,Expected keyword.');
  return rows.filter(row=>row.some(Boolean)).map((r,i)=>{
    if(r.length!==3||!r[0].trim()||(!r[1].trim()&&r[2].trim())) throw Error('Check CSV row '+(i+2)+' for a valid question, source and keyword.');
    return {q:r[0],source:r[1],keyword:r[2]};
  });
}
