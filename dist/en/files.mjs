import {getDocument} from '../vendor/pdf.min.mjs';
import {WorkerMessageHandler} from '../vendor/pdf.worker.min.mjs';
import maps from '../vendor/cmaps.mjs';
globalThis.pdfjsWorker = {WorkerMessageHandler};

class LocalPDFData {
  async fetch({kind,filename}) {
    const data = kind === 'cMapUrl' && maps[filename.replace(/\.bcmap$/,'')];
    if (!data) throw Error('This PDF requires an unsupported resource.');
    return Uint8Array.from(atob(data), c=>c.charCodeAt(0));
  }
}
async function pdfText(file) {
  const task=getDocument({data:new Uint8Array(await file.arrayBuffer()),useWorkerFetch:false,
    BinaryDataFactory:LocalPDFData, useSystemFonts:true, isEvalSupported:false, useWasm:false,verbosity:0});
  try {
    const pdf=await task.promise, pages=[];
    for(let i=1;i<=pdf.numPages;i++) {
      const page=await pdf.getPage(i), content=await page.getTextContent();
      pages.push(content.items.map(x=>x.str===undefined?'':x.str+(x.hasEOL?'\n':' ')).join('').trim());
    }
    return pages.join('\n\n');
  } finally { await task.destroy(); }
}
async function docxText(file) {
  const zip=await globalThis.JSZip.loadAsync(await file.arrayBuffer());
  const part=zip.file('word/document.xml');
  if(!part) throw Error('The Word document body is missing.');
  const xml=new DOMParser().parseFromString(await part.async('string'),'application/xml');
  if(xml.getElementsByTagName('parsererror').length) throw Error('Invalid Word document body.');
  const ns='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  return [...xml.getElementsByTagNameNS(ns,'p')].map(p=>
    [...p.getElementsByTagNameNS(ns,'*')].map(n=>n.localName==='t'?n.textContent:
      n.localName==='tab'?'\t':n.localName==='br'?'\n':'').join('')
  ).join('\n\n');
}
export async function readDocument(file) {
  const ext=file.name.split('.').at(-1).toLowerCase();
  let text;
  if (ext==='pdf') text=await pdfText(file);
  else if(ext==='docx') text=await docxText(file);
  else if(['html','htm'].includes(ext)) {
    const t=document.createElement('template');
    t.innerHTML=await file.text();
    t.content.querySelectorAll('script,style,head,template,noscript').forEach(n=>n.remove());
    t.content.querySelectorAll('br,p,div,h1,h2,h3,li,tr,td,section,article').forEach(n=>n.append('\n'));
    text=t.content.textContent;
  } else if(['txt','md','csv'].includes(ext)) text=await file.text();
  else throw Error('Unsupported file format.');
  if (!text.trim()) throw Error(ext==='pdf'?'No text extracted. Scanned PDFs need OCR first.':'This document has no text to index.');
  return {name:file.name,text,group:'Imported',demo:false};
}
