'use strict';
// Isolated app session. Only the start time is simulated in the long-duration cases.
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {createInterface}=require('node:readline');
const {mkdirSync,writeFileSync}=require('node:fs');
const {resolve}=require('node:path');
const {chromium}=require('playwright-core');
process.chdir(resolve(__dirname,'..'));
const name=process.argv[2]||'uptime-ui';
if(!/^[a-z0-9_-]+$/i.test(name))throw Error('Invalid run name');
const dir=resolve('tests/results',name,'ui');
mkdirSync(dir,{recursive:true});
(async()=>{
 const fixture=spawn(resolve('runtime/python.exe'),['-I','-B','-X','utf8','tests/fixture.py',name],{windowsHide:true,stdio:['pipe','pipe','inherit']});
 const done=once(fixture,'exit');
 let browser;
 try{
  const [line]=await Promise.race([once(createInterface({input:fixture.stdout}),'line'),done.then(()=>{throw Error('No fixture')})]);
  const {url}=JSON.parse(line);
  browser=await chromium.launch({channel:'msedge',headless:true,args:['--disable-gpu','--mute-audio','--disable-background-networking','--use-fake-device-for-media-stream']});
  const p=await browser.newPage({viewport:{width:1390,height:900},locale:'ja-JP',reducedMotion:'reduce'});
  p.setDefaultTimeout(9000);
  const errors=[],outside=[],started=[],layout=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.addInitScript(()=>Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>{throw Error('No microphone')}}));
  await p.route('**/*',async r=>{
   const u=r.request().url();
   if(!u.startsWith(url)&&!u.startsWith('blob:')){outside.push(new URL(u).origin);return r.abort()}
   if(u===url+'api/init'){
    const response=await r.fetch(),data=await response.json();
    started.push(data.uptimeMs);
    return r.fulfill({response});
   }
   return r.continue();
  });
  const timer=p.locator('#elapsed');
  const ready=()=>p.waitForFunction(()=>document.querySelector('#elapsed').dateTime.startsWith('PT'));
  await p.goto(url);await ready();
  const first=await timer.innerText();
  await p.waitForFunction(v=>document.querySelector('#elapsed').textContent!==v,first);
  const beforeReload=await timer.innerText();
  await p.locator('#stage').screenshot({path:resolve(dir,'startup.png')});
  await p.reload();await ready();
  assert.ok(started.length===2&&started[0]>=0&&started[1]>started[0]);
  assert.ok(await timer.innerText()>=beforeReload);
  assert.equal(await p.locator('[role=timer]').getAttribute('aria-live'),'off');
  const tests=[[0,'00:00:00'],[59,'00:00:59'],[60,'00:01:00'],[900,'00:15:00'],[3599,'00:59:59'],
    [3600,'01:00:00'],[3601,'01:00:01'],[90601,'25:10:01'],[360064,'100:01:04']];
  const show=seconds=>p.evaluate(s=>{
   const stamp=performance.now();
   sessionOrigin=stamp-1000*s;
   drawUptime(stamp);
   return [$('elapsed').textContent,$('elapsed').dateTime,$('elapsedArc').getAttribute('stroke-dashoffset'),$('elapsedHand').getAttribute('transform')];
  },seconds);
  for(const [s,t] of tests)assert.deepEqual(await show(s),[t,'PT'+s+'S',String(3600-s%3600),'rotate('+(s%3600)/10+' 100 100)']);
  for(const [width,height,theme,capture] of [[1390,900,'light','light'],[1280,800,'dark','dark'],[1024,768,'light'],[950,631,'light','mid'],[1280,531,'light','short'],[1210,600,'dark'],[1280,680,'light'],[1280,681,'dark'],[1120,720,'dark'],[741,650,'dark'],[740,700,'light'],[390,815,'light','compact'],[320,680,'dark','tiny'],[610,470,'dark']]){
   await p.setViewportSize({width,height});
   await p.evaluate(mode=>document.documentElement.dataset.mode=mode,theme);
   await show(3600+1287);
   const item=await p.evaluate(()=>{
    const rect=q=>document.querySelector(q).getBoundingClientRect();
    const ring=rect('.orbit'),stage=rect('#stage'),time=rect('#elapsed'),name=rect('#name'),phase=rect('#phase'),buttons=rect('.talkControls');
    const overlap=(a,b)=>Math.min(a.right,b.right)>Math.max(a.left,b.left)+.5&&Math.min(a.bottom,b.bottom)>Math.max(a.top,b.top)+.5;
    const boxes=[ring,time,name,phase,buttons];
    return {width:innerWidth,height:innerHeight,ring:Math.round(ring.width),fit:boxes.every(b=>b.width&&b.height&&b.top>=rect('header').bottom-1&&b.bottom<=innerHeight&&b.left>=0&&b.right<=stage.right+1),
      overlap:boxes.some((a,i)=>boxes.slice(i+1).some(b=>overlap(a,b))),overflow:document.documentElement.scrollWidth-innerWidth};
   });
   // Check rendered pixels as well as attributes. A non-scaling stroke can
   // otherwise put the progress arc and hand at different angles after resize.
   const shot=await p.locator('.orbit').screenshot();
   item.paint=await p.evaluate(async image=>{
    const blob=new Blob([Uint8Array.from(atob(image),c=>c.charCodeAt(0))],{type:'image/png'});
    const bmp=await createImageBitmap(blob);
    const canvas=document.createElement('canvas');canvas.width=bmp.width;canvas.height=bmp.height;
    const layer=canvas.getContext('2d',{willReadFrequently:true});
    layer.drawImage(bmp,0,0);bmp.close();
    const rgb=getComputedStyle(document.getElementById('elapsedArc')).stroke.match(/\d+/g).map(Number);
    function distance(minutes){
     const angle=minutes*Math.PI/30;
     const x=Math.round(canvas.width*(1+Math.sin(angle))/2),y=Math.round(canvas.height*(1-Math.cos(angle))/2);
     const pixels=layer.getImageData(x-2,y-2,4,4).data;
     let closest=Infinity;
     for(let i=0;i<pixels.length;i+=4){
      if(pixels[i+3]<240)continue;
      closest=Math.min(closest,Math.max(...rgb.map((v,k)=>Math.abs(v-pixels[i+k]))));
     }
     return closest;
    }
    return [distance(6),distance(19),distance(26),distance(47)];
   },shot.toString('base64'));
   layout.push(item);
   if(capture){
    await p.locator('#stage').screenshot({path:resolve(dir,capture+'.png')});
    if(capture==='light')await p.screenshot({path:resolve(dir,'window.png')});
   }
  }
  await p.evaluate(()=>{settings.avatar='off';apply()});
  assert.ok(await timer.isHidden());
  await p.evaluate(()=>{settings.avatar='round';apply()});
  await timer.waitFor({state:'visible'});
  const result={first,beforeReload,started,layout,errors,outside};
  writeFileSync(resolve(dir,'uptime.json'),JSON.stringify(result,null,2));
  assert.deepEqual(layout.filter(m=>!m.fit||m.overflow>0||m.overlap),[]);
  assert.deepEqual(layout.filter(({paint:[a,b,c,d]})=>Math.max(a,b)+25>=Math.min(c,d)),[]);
  assert.deepEqual(errors,[]);assert.deepEqual(outside,[]);
  console.log('PASS real uptime & reload,',tests.length,'boundaries,',layout.length,'layouts, hide/restore, local only.');
 }finally{if(browser)await browser.close();fixture.stdin.end('\n');await done}
})().catch(e=>{console.error(e);process.exitCode=1});
