// Both editions share one service worker registration for this page load.
export const offlineReady=(async()=>{
  if(!('serviceWorker' in navigator))return false;
  try{
    await navigator.serviceWorker.register('./sw.js');
    await navigator.serviceWorker.ready;
    if(!navigator.serviceWorker.controller)await new Promise(resolve=>navigator.serviceWorker.addEventListener('controllerchange',resolve,{once:true}));
    return true;
  }catch{return false;}
})();
