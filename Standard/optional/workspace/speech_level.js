// Playback only. Work on one complete 48 kHz mono PCM segment at a time.
// Keep the engine output and the reusable backchannel cache untouched.
const speechLevel=(()=>{
 const frame=240,ceiling=.85; // 5 ms, reserve headroom for reconstruction
 const db=power=>10*Math.log10(Math.max(1e-12,power))-.691;
 function samples(bytes){
  if(bytes.byteLength<44||bytes.byteOffset%2)return;
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if(view.getUint32(0)!==0x52494646||view.getUint32(8)!==0x57415645)return;
  let mono=false;
  for(let p=12;p+8<=bytes.length;){
   const id=view.getUint32(p),len=view.getUint32(p+4,true);p+=8;
   if(p+len>bytes.length)return;
   if(id===0x666d7420)mono=len>=16&&view.getUint16(p,true)===1&&view.getUint16(p+2,true)===1&&
    view.getUint32(p+4,true)===48000&&view.getUint16(p+14,true)===16;
   if(id===0x64617461&&mono&&len&&!(len%2))return new Int16Array(bytes.buffer,bytes.byteOffset+p,len/2);
   p+=len+(len%2);
  }
 }
 // On very short synthetic acknowledgements the generator may put a
 // click before the syllable or start another vowel after the silence.
 // Keep a single unambiguous phrase with room for /h/ and the nasal tail.
 // Never use this on free text, repeated assent or multiple PCM chunks.
 function cueSpan(pcm,line){
  if(!/^(?:はい|うん|ええ|なるほど)[。！!]?$/u.test(line)||pcm.length>48000*1.7)return;
  const longer=line.startsWith('なるほど'),groups=[];
  const powers=new Float64Array(Math.ceil(pcm.length/frame));
  let peak=0;
  for(let i=0;i<pcm.length;i++)powers[Math.floor(i/frame)]+=pcm[i]*pcm[i];
  for(const p of powers)peak=Math.max(peak,p);
  if(peak<frame*500**2)return;
  let group;
  for(let j=0;j<powers.length;j++){
   const p=powers[j];
   if(p<.01*peak)continue;
   if(!group||j-group.to>(longer?40:11)){
    group={from:j,to:j+1,power:0};groups.push(group);
   }
   group.to=j+1;group.power+=p;
  }
  const chosen=groups.reduce((a,b)=>a.power>=b.power?a:b);
  const size=chosen.to-chosen.from;
  if(size<(longer?62:19)||groups.some(g=>g!==chosen&&g.power>chosen.power*.28))return;
  const lead=line.startsWith('はい')?18:10;
  const left=Math.max(0,(chosen.from-lead)*frame);
  const right=Math.min(pcm.length,(chosen.to+24)*frame);
  return {left,right};
 }
 // Only the short listener cues are eligible. Leave all answer audio alone.
 function cueBytes(bytes,line=''){
  const pcm=samples(bytes);
  if(!pcm||pcm.byteOffset-bytes.byteOffset!==44||pcm.byteLength+44!==bytes.byteLength)return bytes;
  let left=0,right=pcm.length;
  while(left<right&&Math.abs(pcm[left])<60)left++;
  while(right>left&&Math.abs(pcm[right-1])<60)right--;
  if(right-left<4800)return bytes;
  left=Math.max(0,left-2400);right=Math.min(pcm.length,right+4560);
  const span=line&&cueSpan(pcm,line);
  if(span){left=Math.max(left,span.left);right=Math.min(right,span.right)}
  if(right-left<4800||pcm.length-(right-left)<960)return bytes;
  const out=new Uint8Array(44+2*(right-left));
  out.set(bytes.subarray(0,44));
  out.set(bytes.subarray(44+2*left,44+2*right),44);
  const view=new DataView(out.buffer);
  view.setUint32(4,out.length-8,true);view.setUint32(40,out.length-44,true);
  if(span){
   // Taper just the edge of the retained margin, outside the voice.
   const wave=samples(out);
   for(let i=0;i<frame;i++){
    if(left&&left===span.left)wave[i]=Math.round(wave[i]*i/frame);
    if(right<pcm.length&&right===span.right){
     const j=wave.length-1-i;wave[j]=Math.round(wave[j]*i/frame);
    }
   }
  }
  return out;
 }
 // K-weighted energy, 400 ms windows, 100 ms hop, absolute and relative gates.
 function measure(x,peaks){
  const power=new Float64Array(peaks.length+1);
  let a=0,b=0,c=0,d=0;
  for(let j=0,i=0;j<peaks.length;j++){
   let sum=0,peak=0;
   const end=Math.min(x.length,i+frame);
   for(;i<end;i++){
    const v=x[i]/32768;
    peak=Math.max(peak,Math.abs(v));
    const hi=1.53512485958697*v+a;
    a=-2.69169618940638*v+1.69065929318241*hi+b;
    b=1.19839281085285*v-.73248077421585*hi;
    const y=hi+c;
    c=-2*hi+1.99004745483398*y+d;
    d=hi-.99007225036621*y;
    sum+=y*y;
   }
   power[j+1]=power[j]+sum;peaks[j]=peak;
  }
  const blocks=[];
  for(let j=0;j===0||j+80<=peaks.length;j+=20){
   const end=Math.min(j+80,peaks.length);
   const energy=(power[end]-power[j])/(Math.min(end*frame,x.length)-j*frame);
   if(db(energy)>-70)blocks.push(energy);
  }
  if(!blocks.length)return null;
  const mean=list=>list.reduce((a,b)=>a+b,0)/list.length;
  const threshold=mean(blocks)*.1;
  return {level:db(mean(blocks.filter(v=>v>=threshold))),power};
 }
 function process(bytes,mode='light',percent=100){
  const volume=Math.min(150,Math.max(50,Number(percent)||100))/100;
  if(mode==='raw'&&volume===1)return bytes;
  const x=samples(bytes);
  if(!x)return bytes;
  const n=Math.ceil(x.length/frame),peaks=new Float64Array(n);
  const stats=measure(x,peaks);
  if(!stats)return bytes;
  const {level,power}=stats,strong=mode==='strong',raw=mode==='raw';
  // Avoid amplifying near-silence, breaths or a very short transient.
  const enabled=!raw&&level>-42&&x.length>=4800;
  const profile=new Float64Array(n);
  for(let j=0;j<n;j++){
   let change=0;
   if(enabled){
    const left=Math.max(0,j-16),right=Math.min(n,j+17);
    const local=db((power[right]-power[left])/(Math.min(x.length,right*frame)-left*frame));
    const gate=Math.max(0,Math.min(1,(local-level+26)/14));
    change=gate*Math.max(-3,Math.min(4,(level-local)*(strong ? .44 : .24)));
   }
   profile[j]=10**(change/20);
  }
  // Estimate how much the limiter takes away at 100% before applying the
  // user's volume. Reuse 5 ms energy sums instead of filtering the WAV twice.
  const cap=raw&&volume<=1?1:ceiling,gains=new Float64Array(n);
  function limit(gain){
   for(let j=n-1;j>=0;j--){
    gains[j]=Math.min(profile[j]*gain,cap/peaks[j],j+1<n?gains[j+1]*1.12:Infinity);
   }
   for(let j=1;j<n;j++)gains[j]=Math.min(gains[j],gains[j-1]*1.045);
  }
  let trim=0;
  if(enabled){
   const target=strong ? -12.1 : -13.35;
   const bounded=v=>Math.max(-6,Math.min(strong?10:7,v));
   trim=bounded(target-level+(strong?1.7:1.1));
   limit(10**(trim/20));
   let energy=0;
   for(let j=0;j<n;j++){
    const left=Math.min(gains[j],gains[j-1]??Infinity);
    const right=Math.min(gains[j],gains[j+1]??Infinity);
    energy+=(power[j+1]-power[j])*((left+right)/2)**2;
   }
   const estimate=level+10*Math.log10(energy/power[n]);
   trim=bounded(trim+Math.max(-2,Math.min(2,(target-estimate)*1.35)));
  }
  limit(volume*10**(trim/20));
  // Neither endpoint of a ramp may exceed the current frame's peak cap.
  const out=new Uint8Array(bytes),y=samples(out);
  for(let j=0,i=0;j<n;j++){
   let g=Math.min(gains[j],gains[j-1]??Infinity);
   const end=Math.min(x.length,i+frame);
   const step=(Math.min(gains[j],gains[j+1]??Infinity)-g)/(end-i);
   // The limiter bounds both ends of this ramp to .85 FS. In raw mode
   // with no boost, gain is at most one. Rounding cannot overflow int16.
   // floor(v+.5) agrees with round except at the float just below +.5.
   for(;i<end;i++,g+=step){
    const v=x[i]*g;
    y[i]=v===.49999999999999994?0:Math.floor(v+.5);
   }
  }
  return out;
 }
 return {process,samples,cueBytes};
})();
if(typeof module!=='undefined')module.exports=speechLevel;
