// Optional parallel input, with no audio output. Both channels share the same
// Web Audio frame counter and FIR delay. No microphone data is saved here.
'use strict'
class TurnSampler {
 constructor(rate) {
  if(!Number.isInteger(rate)||rate<8000||rate>384000)throw RangeError('sample rate')
  this.rate=rate
  // Band-limit before decimation. Precompute fractional positions once, and
  // reuse contiguous work buffers without per-tap ring index branches.
  const length=this.length=Math.min(128,Math.max(24,2*Math.ceil(rate/2400)))
  const cutoff=.44*Math.min(1,16000/rate)
  const phases=this.phases=rate%16000===0?1:64
  this.coeff=new Float32Array(length*phases)
  this.a=new Float32Array(length+127)
  this.b=new Float32Array(length+127)
  for(let k=0;k<phases;k++){
   let sum=0
   for(let j=0;j<length;j++){
    const d=j-(length-1)*.5+k/phases
    const w=.42-.5*Math.cos(2*Math.PI*j/(length-1))+.08*Math.cos(4*Math.PI*j/(length-1))
    const c=w*(d?Math.sin(2*Math.PI*cutoff*d)/(Math.PI*d):2*cutoff)
    this.coeff[k*length+j]=c;sum+=c
   }
   for(let j=0;j<length;j++)this.coeff[k*length+j]/=sum
  }
  this.reset()
 }
 reset(){
  this.phase=0;this.used=0;this.tail=0;this.a.fill(0);this.b.fill(0)
  this.pcm=new DataView(new ArrayBuffer(5120))
 }
 push(left,right,gain,start,send){
  const n=this.length,offset=n-1,half=n>>1,c=this.coeff,rate=this.rate,phases=this.phases
  const size=left.length,stereo=right||this.tail>0
  let a=this.a,b=this.b,pcm=this.pcm,used=this.used
  // Keep the preceding n-1 samples followed by the entire render quantum.
  // Advance once per output sample instead of writing a ring twice per input.
  if(a.length<offset+size){
   this.a=new Float32Array(offset+size);this.a.set(a);a=this.a
   this.b=new Float32Array(offset+size);this.b.set(b);b=this.b
  }
  a.set(left,offset)
  if(right){
   if(gain===1)b.set(right,offset)
   else for(let i=0;i<size;i++)b[offset+i]=right[i]*gain
   this.tail=offset
  }else if(stereo){
   b.fill(0,offset,offset+size);this.tail=Math.max(0,this.tail-size)
  }
  let due=rate-this.phase
  const limit=size*16000
  for(;due<=limit;due+=rate){
   const at=Math.floor((due-1)/16000)
   const phase=(at+1)*16000-due
   let x=0,y=0
   // Integer decimation has a single even kernel. Pair its symmetric taps.
   if(phases===1){
    const end=at+n-1
    if(stereo){
     for(let j=0;j<half;j++){
      const w=c[j]
      x+=(a[at+j]+a[end-j])*w;y+=(b[at+j]+b[end-j])*w
     }
    }else for(let j=0;j<half;j++)x+=(a[at+j]+a[end-j])*c[j]
   }else{
    const f=Math.floor(phase*phases/16000)*n
    if(stereo){
     for(let j=0;j<n;j+=2){
      const k=at+j,w=c[f+j],v=c[f+j+1]
      x+=a[k]*w;y+=b[k]*w
      x+=a[k+1]*v;y+=b[k+1]*v
     }
    }else for(let j=0;j<n;j+=2){
     x+=a[at+j]*c[f+j]
     x+=a[at+j+1]*c[f+j+1]
    }
   }
   pcm.setInt16(used,Math.max(-32768,Math.min(32767,Math.round(x*32768))),true)
   pcm.setInt16(used+2,Math.max(-32768,Math.min(32767,Math.round(y*32768))),true)
   used+=4
   if(used===5120){
    send(pcm.buffer,start+at+1)
    pcm=new DataView(new ArrayBuffer(5120));used=0
   }
  }
  a.copyWithin(0,size,size+offset)
  if(stereo)b.copyWithin(0,size,size+offset)
  this.phase=limit+rate-due;this.used=used;this.pcm=pcm
 }
}
if(typeof module==='object')module.exports=TurnSampler
if(typeof registerProcessor==='function'){
 class TurnPair extends AudioWorkletProcessor {
  constructor(){
   super()
   this.rate=new TurnSampler(sampleRate)
   this.gain=0;this.broken=false;this.next=-1
   this.port.onmessage=({data})=>{this.gain=data.gain}
   this.send=(pcm,end)=>this.port.postMessage({pcm,end},[pcm])
  }
  process(inputs){
   const a=inputs[0]?.[0],b=inputs[1]?.[0],gain=this.gain
   const jump=this.next!==-1&&currentFrame!==this.next
   this.next=a?currentFrame+a.length:-1
   if(jump||!a?.length||gain<0||gain>0&&b?.length!==a.length){
    if(!this.broken){
     const reason=jump?'clock':!a?.length?'mic':gain<0?'uncertain':'playback'
     this.rate.reset();this.port.postMessage({gap:true,reason});this.broken=true
    }
    return true
   }
   this.broken=false
   this.rate.push(a,gain>0?b:null,gain,currentFrame,this.send)
   return true
  }
 }
 registerProcessor('strata-turn-pair',TurnPair)
}
