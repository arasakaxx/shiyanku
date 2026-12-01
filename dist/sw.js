const prefix = 'shiyanku:'+self.registration.scope+':';
const cacheName=prefix+'f9e6912ce26f3d60';
const assets=["app.mjs","assessment.mjs","board.mjs","csv.mjs","edition.mjs","en/app.mjs","en/assessment.mjs","en/csv.mjs","en/edition.mjs","en/files.mjs","en/glossary.mjs","en/heldout.mjs","en/sample.mjs","en/store.mjs","en/terms.mjs","engine.mjs","files.mjs","glossary.mjs","heldout-v2.mjs","heldout.mjs","index.html","language.mjs","offline.mjs","procedures.mjs","sample.mjs","start.mjs","store.mjs","style.css","terms.mjs","vendor/LICENSE-cmaps.txt","vendor/LICENSE-font.txt","vendor/LICENSE-jszip.md","vendor/LICENSE-pdfjs.txt","vendor/cmaps.mjs","vendor/jszip.min.js","vendor/pdf.min.mjs","vendor/pdf.worker.min.mjs","vendor/type.css"];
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
