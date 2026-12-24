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
   for(;i<end;i++,g+=step)y[i]=Math.max(-32768,Math.min(32767,Math.round(x[i]*g)));
  }
  return out;
 }
 return {process};
})();
if(typeof module!=='undefined')module.exports=speechLevel;
