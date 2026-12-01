// Record the real local build. Frame counts define both MP4 timing and the matching WebVTT cues.
import {spawn} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {openLocalBuild,launchChrome} from '../tests/local-browser.mjs';

const server=await openLocalBuild(),browser=await launchChrome();
await mkdir('demo',{recursive:true});
const context=await browser.newContext({viewport:{width:1440,height:900},locale:'en-US',deviceScaleFactor:1});
const page=await context.newPage();
const shot=()=>page.screenshot({type:'jpeg',quality:93,animations:'disabled'});
const fps=8, cues=[];
let frames=0,requests=0,collect=false;
context.on('request',()=>{if(collect)requests++;});
const encoder=spawn('ffmpeg',['-hide_banner','-loglevel','error','-y','-f','image2pipe','-framerate',String(fps),'-c:v','mjpeg','-i','pipe:0','-c:v','libx264','-preset','fast','-crf','17','-pix_fmt','yuv420p','-movflags','+faststart','demo/shiyanku-walkthrough.mp4'],{stdio:['pipe','ignore','inherit']});
const finished=once(encoder,'exit');
const btn=name=>page.getByRole('button',{name,exact:true});
const nav=name=>page.getByRole('navigation').getByRole('link',{name,exact:true}).click();
async function caption(text){
  await page.evaluate(text=>{
    let el=document.querySelector('#walkthrough-caption');
    if(!el){el=document.createElement('aside');el.id='walkthrough-caption';document.body.append(el);}
    Object.assign(el.style,{position:'fixed',inset:'auto 0 0',zIndex:2147483647,background:'#102e34',color:'#fff',padding:'14px 42px',font:'500 23px/1.4 system-ui',borderTop:'4px solid #74beaa',pointerEvents:'none',whiteSpace:'pre-line'});
    // The dialog occupies the browser top layer; keep the recording caption above its backdrop.
    const parent=document.querySelector('dialog[open]')||document.body;
    if(el.parentNode!==parent)parent.append(el);
    el.textContent=text;
  },text);
}
async function writeFrame(buf){if(!encoder.stdin.write(buf))await once(encoder.stdin,'drain');frames++;}
async function hold(seconds){
  const buf=await shot();
  for(let i=0;i<seconds*fps;i++)await writeFrame(buf);
}
async function scene(seconds,text,action){
  cues.push({start:frames/fps,end:frames/fps+seconds,text});
  await caption(text);
  if(!action){await hold(seconds);return;}
  await hold(1);
  // Sample interaction while it happens; hold the resulting frame for reading.
  let pending=true,problem;
  const task=action().catch(e=>{problem=e;}).finally(()=>pending=false);
  let taken=0;
  while(pending && taken<(seconds-2)*fps){
    // During a navigation Chromium can temporarily have no compositor surface.
    let frame;
    try{frame=await shot();}catch(e){if(!/capture screenshot|navigation|context was destroyed/i.test(e.message))throw e;break;}
    await writeFrame(frame);taken++;await new Promise(r=>setTimeout(r,90));
  }
  await task;if(problem)throw problem;
  await caption(text);
  const buf=await shot();
  while(taken++<(seconds-1)*fps)await writeFrame(buf);
}
async function query(q){
  const field=page.locator('#question');await field.fill('');await field.pressSequentially(q,{delay:45});
  await btn('Search').click();await page.waitForSelector('#confidence');
}
async function focusAt(selector){await page.locator(selector).first().evaluate(el=>window.scrollTo(0,el.getBoundingClientRect().top+scrollY-24));}
const stamp=s=>new Date(s*1000).toISOString().slice(11,23);
try{
  await page.goto(server.url+'?lang=en');await page.getByText('Offline ready',{exact:true}).waitFor();
  await page.evaluate(()=>document.fonts.ready);
  const baseline=server.logs.length;collect=true;
  await scene(9,'Can a small assembly shop find answers in its own procedures before buying an AI service?\nThis trial runs on an office laptop. The documents stay in the browser.');
  await scene(9,'Load Clearisle Electronics Assembly, a fictional supplier. Its 31 files include work instructions, case records and two tables.',async()=>{await btn('Load sample company').click();await btn('Run acceptance').waitFor();});
  await scene(13,'Look up a fixture by its part code. The first passage gives the inspection interval; its filename and line number identify the source.',async()=>{await nav('Q&A');await query('When should I inspect FX-81 spring probes?');await focusAt('.confidence');assert.equal(await page.locator('#confidence').innerText(),'Found');});
  await scene(9,'Now try an unknown part code. With no matching features, the trial says Not found and leaves the result list empty.',async()=>{await query('What is QZX?');await focusAt('.confidence');assert.equal(await page.locator('#confidence').innerText(),'Not found');});
  await scene(12,'Run acceptance before loading a glossary. The same questions are scored with BM25, character n-grams and their weighted combination.',async()=>{await nav('Acceptance');await btn('Run acceptance').click();await page.waitForSelector('#comparison');await focusAt('#decision');});
  await scene(11,'The decision card uses top-three hits on answerable questions. False assurances count unanswerable questions marked Found. Inspect both before expanding.');
  await scene(11,'A salesperson asks about a bid, but the source calls it an offer. Open the failed question to see what was expected and what was returned.',async()=>{await page.locator('.failure').filter({hasText:'bid expiry'}).evaluate(el=>window.scrollTo(0,el.getBoundingClientRect().top+scrollY-30));});
  await scene(11,'Add bid and offer to one synonym group. The glossary works in both directions and is saved on this device.',async()=>{await page.locator('.failure').filter({hasText:'bid expiry'}).getByRole('button').click();await page.locator('#syn-terms').pressSequentially('bid',{delay:120});await page.locator('#syn-terms').press('Enter');await page.locator('#syn-terms').pressSequentially('offer',{delay:120});});
  await scene(11,'Save the terms and run the test again. The comparison identifies the question that changed from a miss to a hit.',async()=>{await btn('Save synonyms').click();await page.locator('dialog').waitFor({state:'hidden'});await btn('Run again').click();await page.waitForSelector('#changes li');await focusAt('#changes');});
  await scene(11,'Export the report for the manager. It includes both question sets, the measurement settings, the decisions and the missed passages.',async()=>{await btn('Export acceptance report').click();await btn('Print or save PDF').waitFor();await page.pdf({preferCSSPageSize:true});});
  assert.equal(requests,0);assert.equal(server.logs.length,baseline);
  async function showTrace(){
    await page.evaluate(data=>{
      const panel=document.createElement('div');
      Object.assign(panel.style,{position:'fixed',right:'28px',top:'130px',zIndex:9999,padding:'24px',minWidth:'330px',background:'#133535',color:'white',border:'2px solid #82c2b0',borderRadius:'8px',font:'20px/1.6 system-ui',boxShadow:'0 4px 24px #0003'});
      panel.innerText='RECORDING NETWORK MONITOR\nBrowser connection: '+(navigator.onLine?'online':'offline')+'\nRequests during operations: '+data.requests+'\nServer requests since load: '+data.serverRequests;
      panel.id='recording-monitor';document.body.append(panel);
    },{requests,serverRequests:server.logs.length-baseline});
  }
  await showTrace();
  await scene(9,'Network check: the browser recorded 0 requests after initial load during search, acceptance, glossary editing and report export.');
  collect=false;
  await scene(10,'Disconnect and reload. The service worker restores the app, the saved report reopens, and the local server receives 0 new requests.',async()=>{await context.setOffline(true);await page.reload();await page.getByText('Offline ready',{exact:true}).waitFor();await btn('Print or save PDF').waitFor();assert.equal(server.logs.length,baseline);await showTrace();});
  await scene(10,'Read the passage before relying on it. Scanned pages need OCR. Multi-column documents can lose their reading order. This is a single-user trial.',async()=>{await page.locator('#recording-monitor').evaluate(el=>el.remove());await nav('Help');await focusAt('.guide article:nth-child(4)');});
  await page.evaluate(()=>{
    const card=document.createElement('section');
    Object.assign(card.style,{position:'fixed',inset:0,zIndex:2147483646,background:'#103638',color:'white',padding:'110px 100px',font:'24px/1.55 system-ui'});
    card.innerHTML='<h1 style="color:white;font:64px Georgia">Shiyanku — Trial Library</h1><p style="margin:44px 0 8px">Live demo</p><b>https://arasakaxx.github.io/shiyanku/?lang=en</b><p style="margin:28px 0 8px">Source code</p><b>https://github.com/arasakaxx/shiyanku</b><p style="max-width:1080px;margin-top:50px">Started by a student author who decides where it is published and entered. Claude Code screened the problem, wrote the specifications and reviewed each round in a real browser. OpenAI Codex wrote the code, tests and sample data, and captured the screenshots.</p>';
    document.body.append(card);
  });
  await scene(12,'Try the English demo or inspect the source. All sample company data is fictional.');
  encoder.stdin.end();const [exit]=await finished;assert.equal(exit,0);
  await writeFile('demo/shiyanku-walkthrough.vtt','WEBVTT\n\n'+cues.map((c,i)=>(i+1)+'\n'+stamp(c.start)+' --> '+stamp(c.end)+'\n'+c.text).join('\n\n')+'\n');
  console.log(frames/fps+' seconds, '+cues.length+' cues, '+requests+' measured requests');
}finally{if(!encoder.stdin.writableEnded)encoder.kill();await browser.close();server.close();}
