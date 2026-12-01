// Compile only application copy. User inputs and imported documents never pass through the catalog.
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
const copy=JSON.parse(await readFile(new URL('./english-copy.json',import.meta.url),'utf8'));
function english(source){
  return source.split(/(["'<>\n])/).map(part=>{
    if(Object.hasOwn(copy,part))return copy[part];
    if(/\p{Script=Han}/u.test(part))throw Error('Missing English copy: '+part);
    return part;
  }).join('');
}
export async function localize(out){
  const index=join(out,'index.html'),html=await readFile(index,'utf8');
  const shell=html.match(/<template id="shell-zh">([\s\S]*?)<\/template>/)[1];
  await writeFile(index,html.replace('<!-- ENGLISH_SHELL -->','<template id="shell-en">'+english(shell)+'</template>').replace('<title>試驗庫｜本機知識庫</title>','<title>Shiyanku — Trial Library</title>'));
  for(const file of ['app','assessment','csv','glossary','files','store']){
    let code=english(await readFile(join(out,file+'.mjs'),'utf8'));
    code=code.replaceAll("from './offline.mjs'","from '../offline.mjs'").replaceAll("from './engine.mjs'","from '../engine.mjs'").replaceAll("from './board.mjs'","from '../board.mjs'").replaceAll("from './vendor/","from '../vendor/");
    if(file==='store')code=code.replace("'shiyanku:'","'shiyanku:en:'");
    await writeFile(join(out,'en',file+'.mjs'),code);
  }
}
