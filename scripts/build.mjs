import {localize} from './localize.mjs';
import {cp,mkdir,readdir,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url)), out=path.join(root,'dist');
await mkdir(out,{recursive:true});
await cp(path.join(root,'src'),out,{recursive:true});
await localize(out);
async function entries(p) {
  const items=await readdir(path.join(out,p),{withFileTypes:true});
  return (await Promise.all(items.map(i=>i.isDirectory()?entries(path.join(p,i.name)):path.join(p,i.name)))).flat().sort();
}
const files=(await entries('')).filter(name=>name!=='sw.js');
const hash=createHash('sha256');
for(const name of files)hash.update(name).update(await readFile(path.join(out,name)));
const version=hash.digest('hex').slice(0,16);
await writeFile(path.join(out,'sw.js'),`
const prefix = 'shiyanku:'+self.registration.scope+':';
const cacheName=prefix+'${version}';
const assets=${JSON.stringify(files)};
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(cacheName);
  await cache.addAll(assets);
  await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith(prefix)&&key!==cacheName)await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>event.respondWith((async()=>{
  const cache=await caches.open(cacheName);
  const key=event.request.mode==='navigate'?'./index.html':event.request;
  return await cache.match(key)||Response.error();
})()));
`.trimStart());
console.log('已建立 dist，共 '+(files.length+1)+' 個檔案，版本 '+version);
