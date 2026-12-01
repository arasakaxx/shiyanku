import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {once} from 'node:events';

export const root=fileURLToPath(new URL('../',import.meta.url));
export async function openLocalBuild(){
  const dist=resolve(root,'dist'),logs=[];
  const server=createServer(async(req,res)=>{
    logs.push(req.url);
    const path=new URL(req.url,'http://localhost').pathname;
    const file=resolve(dist,decodeURIComponent(path.slice('/shiyanku/'.length))||'index.html');
    if(!path.startsWith('/shiyanku/')||!file.startsWith(dist+sep)){res.writeHead(404).end();return;}
    try{
      const body=await readFile(file);
      res.writeHead(200,{'content-type':({'.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.html':'text/html'})[extname(file)]||'application/octet-stream'}).end(body);
    }catch{res.writeHead(404).end();}
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  return {url:'http://127.0.0.1:'+server.address().port+'/shiyanku/',logs,close:()=>server.close()};
}
export async function launchChrome(){
  const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright-core');
  return chromium.launch({executablePath:process.env.CHROME_PATH||undefined,args:process.env.CHROME_SINGLE_PROCESS==='1'?['--single-process','--no-zygote','--disable-gpu']:[]});
}
