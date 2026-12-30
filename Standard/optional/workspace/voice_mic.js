class StrataMicBuffer extends AudioWorkletProcessor {
 constructor(){
  super();this.buffer=new Float32Array(1024);this.used=0;
  // A disconnected processor can remain active in a long-lived AudioContext.
  // Finish only on explicit release. Missing input may simply be a pause.
  this.released=false;
  this.port.onmessage=({data})=>{
   if(data==='release'){this.released=true;this.port.onmessage=null;this.port.close()}
  };
 }
 process(inputs){
  if(this.released)return false;
  const channel=inputs[0]?.[0];
  if(channel){
   // AudioWorklet usually supplies 128 samples. Copy those quanta directly,
   // including the first block after a device change. Keep the split path
   // for non-divisors of the 1024-sample recognition frame.
   for(let offset=0;offset<channel.length;){
    const size=Math.min(channel.length-offset,this.buffer.length-this.used);
    this.buffer.set(size===channel.length?channel:channel.subarray(offset,offset+size),this.used);
    offset+=size;this.used+=size;
    if(this.used===this.buffer.length){
     this.port.postMessage(this.buffer,[this.buffer.buffer]);
     this.buffer=new Float32Array(1024);this.used=0;
    }
   }
  }
  return true; // The output remains silent: never monitor the microphone on speakers.
 }
}
registerProcessor('strata-mic-buffer',StrataMicBuffer);
