const prefix = 'shiyanku:'+self.registration.scope+':';
const cacheName=prefix+'792f2f4fc7e5a809';
const assets=["app.mjs","assessment.mjs","board.mjs","csv.mjs","engine.mjs","files.mjs","glossary.mjs","heldout-v2.mjs","heldout.mjs","index.html","procedures.mjs","sample.mjs","store.mjs","style.css","vendor/LICENSE-cmaps.txt","vendor/LICENSE-font.txt","vendor/LICENSE-jszip.md","vendor/LICENSE-pdfjs.txt","vendor/cmaps.mjs","vendor/jszip.min.js","vendor/pdf.min.mjs","vendor/pdf.worker.min.mjs","vendor/type.css"];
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
