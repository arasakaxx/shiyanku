const opening = new Promise((resolve,reject)=>{
  const req=indexedDB.open('shiyanku:'+new URL('.',location.href).pathname,1);
  req.onupgradeneeded=()=>req.result.createObjectStore('workspace');
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(req.error);
});
export async function restore() {
  const db=await opening;
  return new Promise((resolve,reject)=>{
    const req=db.transaction('workspace').objectStore('workspace').get('state');
    req.onsuccess=()=>resolve(req.result); req.onerror=()=>reject(req.error);
  });
}
export async function persist(state) {
  const db=await opening;
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('workspace','readwrite'), store=tx.objectStore('workspace'), read=store.get('revision');
    let conflict=false;
    read.onsuccess=()=>{
      if((read.result??0)!==state.revision){conflict=true;tx.abort();return;}
      const revision=state.revision+1;
      store.put({...state,revision},'state'); store.put(revision,'revision');
    };
    tx.oncomplete=()=>resolve(state.revision+1);
    tx.onabort=tx.onerror=()=>reject(Error(conflict?'另一個分頁已更新資料，請重新整理再試。':'瀏覽器儲存失敗，請檢查可用空間。'));
  });
}
