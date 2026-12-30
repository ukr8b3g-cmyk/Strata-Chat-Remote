'use strict';
// Start synthesizing at most one sentence ahead, only after the preceding
// one actually starts playing. Readiness is not proof the user heard it.
class SpeechQueue {
  constructor(active,failed){
    this.active=active;this.failed=failed;
    this.done=this.gate=Promise.resolve();
  }
  add(prepare,play){
    // Catch errors immediately, including a rejection during a long playback.
    // Report them in playback order, unless this response has been cancelled.
    const prepared=this.gate.then(()=>this.active()?prepare():null)
      .then(value=>({value}),error=>({error}));
    let advance;
    this.gate=new Promise(resolve=>{advance=resolve});
    this.done=this.done.then(async()=>{
      if(!this.active())return;
      const item=await prepared;
      if(!this.active())return;
      if('error' in item)throw item.error;
      await play(item.value,advance);
    }).catch(e=>{if(this.active())this.failed(e)}).finally(advance);
  }
}

function releaseMicBuffer(node){
  node.onprocessorerror=null;
  node.port.onmessage=null;
  node.port.postMessage('release');
  node.port.close();
  node.disconnect();
}

// One audio clock for the output reference, amplitude meter and microphone.
class AudioSession {
  constructor(ui) {
    this.ui=ui;
    this.pending=null;
    this.input=null;
    this.playing=null;
    this.context=null;
    this.generation=0;
    this.volume=0;
  }
  async ready() {
    if (!this.context) this.context=new AudioContext({sampleRate:48000});
    if (this.context.state==='suspended') await this.context.resume();
  }
  stopOutput() {
    const p=this.playing;
    if (p) {
      this.playing=null;
      p.src.stop();
      p.finish();
    }
    this.volume=0;
  }
  async play(wav, text, signal, rate,volume,offset=0,started) {
    await this.ready();
    const buffer=await this.context.decodeAudioData(wav.slice(0));
    if (signal.aborted) return;
    this.stopOutput();
    const ctx=this.context;
    const src=ctx.createBufferSource();
    src.buffer=buffer;
    src.playbackRate.value=rate??this.ui.tuning?.()?.ttsRate??1;
    const gain=ctx.createGain();
    gain.gain.value=(volume??this.ui.tuning?.()?.volume??100)/100;
    src.connect(gain);gain.connect(ctx.destination);
    const reference=this.input?StrataDuplex.echoReference(new Int16Array(wav,44),ctx.sampleRate):null;
    if(reference)reference.level=gain.gain.value;
    // The source changes the sampling speed for natural phrasing. Compare the
    // microphone with the samples actually rendered, using the same bounded
    // reference as the full voice workspace. This branch has silent output.
    let tap=null;
    const detach=()=>{
      if(!tap)return;
      releaseMicBuffer(tap);tap=null
    };
    return new Promise(done=>{
      const item=this.playing={src,gain,wav,reference,text,start:ctx.currentTime-offset/src.playbackRate.value,finish:()=>{
        if (this.playing===item) this.playing=null;
        // Device buffers and room reflections outlive the source node.
        if(reference&&this.input&&gain.gain.value>0){
          const rendered=item.rendered;
          this.input.tail={reference:rendered||reference,text,
            start:rendered?ctx.currentTime-rendered.filled/ctx.sampleRate:item.start,
            rate:rendered?1:src.playbackRate.value,until:ctx.currentTime+.75};
        }
        detach();
        this.ui.onPlayback?.(false);
        src.onended=null; src.disconnect();gain.disconnect();this.volume=0;done();
      }};
      if(reference&&gain.gain.value>0&&src.playbackRate.value!==1&&this.processorReady){
        try{
          tap=new AudioWorkletNode(ctx,'strata-mic-buffer');
          tap.port.onmessage=({data})=>{
            if(this.playing!==item||!this.input||(!item.rendered&&!data.some(x=>x!==0)))return;
            item.rendered=StrataDuplex.feedPlayback(item.rendered,data,ctx.sampleRate);
            item.rendered.level=gain.gain.value;item.tapped=ctx.currentTime
          };
          tap.onprocessorerror=detach;
          src.connect(tap);tap.connect(ctx.destination)
        }catch{detach()}
      }
      src.onended=item.finish;
      src.start(0,offset);
      this.ui.onPlayback?.(true);
      started?.();
    });
  }
  level() {
    if (this.playing) {
      const {src,start}=this.playing;
      const data=src.buffer.getChannelData(0);
      const i=Math.floor((this.context.currentTime-start)*src.buffer.sampleRate*src.playbackRate.value);
      let sum=0;
      for(let j=i; j<i+512; j+=4) sum+=Math.abs(data[j]||0);
      return Math.min(1,sum/7);
    }
    return this.volume;
  }
  audioOptions() {
    const p=this.ui.tuning?.()||{};
    return {echoCancellation:p.echoCancellation??true,noiseSuppression:p.noiseSuppression??true,
      autoGainControl:p.autoGainControl??true,channelCount:1};
  }
  async applyInput() {
    const track=this.input?.stream.getAudioTracks()[0];
    if(track?.applyConstraints)await track.applyConstraints(this.audioOptions());
  }
  async listen() {
    const generation=++this.generation;
    await this.ready();
    const ctx=this.context;
    if (!this.processorReady) {
      await ctx.audioWorklet.addModule('/mic.js');
      this.processorReady=true;
    }
    if (generation!==this.generation) return;
    const stream=await navigator.mediaDevices.getUserMedia({audio:this.audioOptions(),video:false});
    if (generation!==this.generation) {stream.getTracks().forEach(t=>t.stop());return;}
    try {
      const src=ctx.createMediaStreamSource(stream);
      const node=new AudioWorkletNode(ctx,'strata-mic-buffer');
      const input=this.input={stream,src,node,noise:.002,pre:[],voice:null,consecutive:0,habit:{}};
      node.port.onmessage=({data})=>{if(this.input===input&&!input.paused)this.frame(input,data)};
      stream.getAudioTracks()[0].onended=()=>{if(this.input===input)this.ui.end()};
      src.connect(node);node.connect(ctx.destination); // worklet output is silent
      this.ui.phase('聞いています');
    } catch(e) {
      stream.getTracks().forEach(t=>t.stop());
      this.end();throw e;
    }
  }
  pauseInput(paused) {
    const s=this.input;
    if(!s||!!s.paused===paused)return;
    s.paused=paused;
    this.reset(s);this.volume=0;
    for(const track of s.stream.getAudioTracks())track.enabled=!paused;
    if(!this.ui.busy())this.ui.phase(paused?'聞き取りを一時停止中':'聞いています');
  }
  end() {
    ++this.generation;
    const s=this.input;
    this.input=null;
    if (s) {
      releaseMicBuffer(s.node);
      s.stream.getTracks().forEach(t=>{t.onended=null;t.stop()});
      s.src.disconnect();
      this.reset(s);
    }
    this.volume=0;
  }
  reset(s) {
    if (!s) return;
    if (s.voice) {
      this.restoreGain(s.voice);
      s.voice.abort?.abort();
      s.voice.partialAbort?.abort();
      clearTimeout(s.voice.timer);
    }
    s.voice=null;s.pre=[];s.consecutive=0;
    this.ui.preview('');
  }
  frame(s, samples) {
    const config=this.ui.tuning?.()||{};
    const song=this.ui.song?.();
    if(song&&(!['interrupt','smart'].includes(config.barge)||s.songLong)){
      if(s.songLong&&samples.every(x=>Math.abs(x)<.01))s.songLong=false;
      if(s.voice||s.pre.length)this.reset(s);
      return;
    }
    if(config.barge==='wait'&&this.ui.busy()){
      if(s.voice||s.pre.length)this.reset(s);
      return;
    }
    const ctx=this.context,rate=ctx.sampleRate;
    const ms=samples.length*1000/rate;
    let frame=samples,correlation=0;
    const p=this.playing;
    if(s.tail&&ctx.currentTime>s.tail.until)s.tail=null;
    if(s.tail){
      const t=s.tail;
      const match=StrataDuplex.echoFrame(t.reference,frame,rate,ctx.currentTime-t.start,t.rate);
      correlation=t.reference.score||0;
      if(match)frame=new Float32Array(frame.length);
      else if(t.reference.cleaned)frame=Float32Array.from(t.reference.cleaned);
    }
    if (p?.reference) {
      const live=p.rendered&&ctx.currentTime-p.tapped<.32,ref=live?p.rendered:p.reference;
      const match=StrataDuplex.echoFrame(ref,frame,rate,live?ref.filled/rate:ctx.currentTime-p.start,
        live?1:p.src.playbackRate.value);
      correlation=Math.max(correlation,ref.score||0);
      if(match)frame=new Float32Array(frame.length);
      else if(ref.cleaned)frame=Float32Array.from(ref.cleaned);
    }
    let power=0;
    for (const n of frame)power+=n*n;
    const level=Math.sqrt(power/frame.length);
    this.volume=Math.min(1,level*11);
    // A room can return several delayed copies of our own voice. A single
    // matching block is not enough to dismiss a real interruption. Require
    // sustained sample-level correlation, keep pre-roll, and let independent
    // speech break through even while the loudspeaker is active.
    if(!p&&!s.tail)s.echoMs=0;
    else if(correlation>=.76)s.echoMs=Math.min(215,(s.echoMs||0)+ms);
    else s.echoMs=Math.max(0,(s.echoMs||0)-ms*(level>.008?1.45:.38));
    const dominated=correlation>=.76&&s.echoMs>=42;
    if(dominated)frame=new Float32Array(frame.length);
    const voiced=!dominated&&level>Math.max(.008,s.noise*3.6)/(config.sensitivity||1);
    if(!voiced&&!s.voice&&!p)s.noise=Math.max(.0005,Math.min(.015,s.noise*.96+level*.04));
    if(!s.voice){
      s.pre.push(frame);
      if(s.pre.length>Math.ceil(480/ms))s.pre.shift();
      s.consecutive=voiced?s.consecutive+1:0;
      if(s.consecutive*ms<(s.echoMs>25?115:50))return;
      s.voice={frames:s.pre.splice(0),active:0,quiet:0,version:0,variants:[],prefix:'',partial:null,
        song,overlap:this.ui.busy(),playId:this.ui.playId?.(),spoken:p?.text||'',prior:s.tail?.text||'',matchMs:0,signalMs:0};
      this.ui.phase('聞き取り中');
      if(!song&&!p&&!s.voice.overlap)this.ui.onVoice?.();
    }
    const v=s.voice;
    if(correlation>=.76)v.matchMs+=ms;
    if(voiced||correlation>=.76)v.signalMs+=ms;
    if(voiced&&p?.text&&v.spoken!==p.text){
      // A single leaked utterance can span several short TTS buffers.
      // Text is bounded to this capture; never consult unrelated history.
      v.prior=(v.prior+v.spoken).slice(-900);v.spoken=p.text;
    }
    if(v.active||!voiced)v.frames.push(frame);
    if(voiced){
      if(!v.overlap&&v.quiet>=240){
        StrataDuplex.observePause(s.habit,v.quiet,v.active);
        if(v.active>=420)v.breathMs=Math.max(v.breathMs||0,v.quiet);
      }
      v.active+=ms;v.quiet=0;
      if(config.barge==='interrupt'&&v.overlap&&!song&&p&&v.active>=280&&
          v.matchMs<v.signalMs*.28&&v.playId&&v.playId===this.ui.playId?.())this.lowerGain(v,p);
      if(v.timer||v.abort){
        clearTimeout(v.timer);v.timer=null;
        // A breath ended before the provisional ASR response arrived. Keep
        // the loopback HTTP request alive and discard it by revision below.
        // Aborting fetch here resets the browser's keep-alive socket.
        v.abort=null;
        v.version++;
      }
    }else v.quiet+=ms;
    if(v.song&&v.active>3500){this.reset(s);s.songLong=true;return}
    if(v.quiet>=260&&v.active<75){this.reset(s);this.ui.idle();return;}
    // Recognize long speech without committing a turn. Keep its tail for endpoint detection.
    if(!v.partial&&!v.abort&&v.frames.length*ms>=20000)this.partial(s,v,ms,rate);
    if(v.quiet>=240&&!v.abort&&!v.timer)void this.check(s,v,rate);
  }
  lowerGain(v,p) {
    if(v.lowered===p||p!==this.playing)return;
    const g=p.gain.gain;
    v.lowered=p;v.fullLevel=g.value;
    g.cancelScheduledValues(this.context.currentTime);
    g.setTargetAtTime(v.fullLevel*.18,this.context.currentTime,.024);
  }
  restoreGain(v) {
    if(v.lowered&&v.lowered===this.playing){
      const g=v.lowered.gain.gain;
      g.cancelScheduledValues(this.context.currentTime);
      g.setTargetAtTime(v.fullLevel,this.context.currentTime,.038);
    }
    v.lowered=null;
  }
  yieldToCommand(s,v,text) {
    // A short breath may have ended while ASR was running. The new words
    // are not a second turn. Let only a clear stop/pause affect the old
    // playback; only a final transcript can submit the request or run tools.
    if(this.input!==s||s.voice!==v||!v.overlap||v.song||v.yielded||v.prefix||
       !v.playId||v.playId!==this.ui.playId?.()||!text||v.active<140||
       !['interrupt','smart'].includes(this.ui.tuning?.()?.barge))return;
    const q=text.normalize('NFKC').trim();
    if(!/^(?:(?:あ|え|あの|えっと)[、, ]*)?(?:(?:いったん|一旦|ちょっと|少し)[、, ]*)?(?:[待ま]って(?:て)?|止めて|とめて|ストップ|すとっぷ|一時停止)(?:して|ください|下さい|ね)?[、,。! ]*$/u.test(q))return;
    if(this.isPlayback(q,v)||v.matchMs>v.signalMs*.45)return;
    const token=StrataDuplex.clean(q);
    if(token&&(StrataDuplex.clean((v.spoken||'')+(v.prior||''))).includes(token))return;
    v.yielded=true;
    this.ui.yieldSpeech?.(v);
  }
  partial(s,v,ms,rate) {
    let split=0,least=Infinity;
    for(let i=Math.ceil(14000/ms);i<Math.floor(19000/ms);i++){
      let score=0;
      for(const sample of v.frames[i])score+=sample*sample;
      if(score<least){split=i;least=score}
    }
    const wave=AudioSession.wave(v.frames.splice(0,split),rate);
    v.partialAbort=new AbortController();
    v.partial=this.ui.asr(wave,v.partialAbort.signal).then(({text})=>{
      if(this.input!==s||v!==s.voice)return;
      v.prefix+=text.trim();
      this.ui.preview(v.prefix);
    }).catch(e=>{
      if(v===s.voice){this.reset(s);this.ui.error(e.message);this.ui.idle()}
    }).finally(()=>{v.partial=null;v.partialAbort=null});
  }
  isPlayback(q,v) {
    const spoken=(v.prior||'')+(v.spoken||'');
    if(!spoken)return false;
    if(StrataDuplex.echoText(q,spoken))return true;
    // Protect deliberate controls, corrections and questions even during the tail.
    const action=StrataDuplex.interruption(q,{overlap:true,voiceMs:v.active});
    if(action==='stop'||action==='pause'||/[?？]|違う|違いま|訂正|じゃなく|ではなく|やめて|止めて|待って/.test(q))return false;
    const fold=x=>x.normalize('NFKC').replace(/[\s\p{P}]/gu,'').replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-96));
    const fragment=fold(q);
    // Reject only short residuals from a strongly matched playback. Commands
    // and new user questions above are always evaluated first.
    if(v.matchMs>230&&v.matchMs>.78*v.signalMs&&v.active<180&&fragment.length<13)return true;
    if(v.active<380&&/^(?:ふっ?|ふう|はっ|っ)$/.test(fragment))return true;
    return fragment.length>=4&&fragment.length<=11&&fold(spoken).includes(fragment);
  }
  async check(s,v,rate) {
    const revision=v.version;
    const current=()=>this.input===s&&v===s.voice&&revision===v.version;
    v.abort=new AbortController();
    try {
      if(v.partial)await v.partial;
      if(!current())return;
      const data=AudioSession.wave(v.frames,rate);
      let result=await this.ui.asr(data,v.abort.signal);
      this.yieldToCommand(s,v,result.text);
      // The ASR request can finish after a short breath. Its text must never
      // be submitted, but can confirm a dropped operator in this same turn.
      if(this.input===s&&v===s.voice&&!v.prefix&&!v.song&&result.text?.length<=96&&
          /(?:答え|結果)/u.test(result.text)){
        const readings=v.readings??=[];readings.push(result.text);if(readings.length>12)readings.shift();
      }
      if(!current())return;
      if(v.song){
        this.reset(s);
        if(v.song===this.ui.song?.())v.song.command(result.text);
        return;
      }
      // Same short-fragment check as the daily voice controller. Only an
      // incomplete syllable overlapping playback gets a second decode.
      const fragment=text=>!/[?？]/u.test(text)&&
        /^(?:[あえうすま]|[んン]+[っッくぐクグー]*|すとっ?|ストッ?|まっ|とめ)$/u.test(StrataDuplex.clean(text));
      if(v.overlap&&!v.prefix&&v.active<550&&fragment(result.text)){
        // A continuation invalidates this attempt through the normal frame
        // revision and abort path. Do not classify the new sound in isolation.
        const early=StrataDuplex.clean(result.text)==='う'&&v.active<400;
        const wait=(early?300:585)-v.quiet;
        if(wait>0)await new Promise(resolve=>setTimeout(resolve,wait));
        if(!current())return;
        const extra=Math.max(0,Math.ceil((585-v.quiet)*rate/1000));
        const frames=extra?[...v.frames,new Float32Array(extra)]:v.frames;
        result=await this.ui.asr(AudioSession.wave(frames,rate),v.abort.signal);
        if(!current())return;
        if(fragment(result.text)){
          this.reset(s);this.ui.idle();return;
        }
      }
      let q=StrataDuplex.spokenContext(v.prefix+result.text.trim());
      if(!q||this.isPlayback(q,v)){
        this.reset(s);this.ui.idle();return;
      }
      const config=this.ui.tuning?.()||{};
      if(config.asrContext!==false){
        if(!v.prefix&&StrataDuplex.consistentCalculation)q=StrataDuplex.consistentCalculation(q,v.readings);
        const history=config.contextMode==='off'?[]:this.ui.history();
        q=StrataDuplex.consistentSpelling(q,v.variants,history);
        if(StrataDuplex.spokenTerms)q=StrataDuplex.spokenTerms(q,history,config.detail);
      }
      v.variants.push(q);
      this.ui.preview(q);
      const action=StrataDuplex.interruption(q,{overlap:v.overlap,voiceMs:v.active});
      const options={overlap:v.overlap,pauseMs:s.habit?.pauseMs,breathMs:v.breathMs,
        recentGap:Math.max(0,...(s.habit?.gaps||[])),canResume:!!globalThis.VoiceActions?.hasBookmark?.(),
        tail:result.text,narrating:!!v.prefix||v.active>=10500};
      const raw=StrataDuplex.endpoint(q,options);
      const decision=globalThis.StrataAck?.boundary(q,raw,options)??raw;
      const fixed=config.endMode==='custom'?config.silenceMs:Number(config.endMode);
      const offset=v.overlap?0:(config.pauseMs??0);
      const interrupt=v.overlap&&['interrupt','revise'].includes(config.barge);
      const command=/^(?:要点だけ|もっと短く|続けて|再開して|戻る|再検索して|覚えておいて|覚えて)[。!！]*$/.test(q);
      if(s.habit&&!v.overlap&&v.active>550)s.habit.tempo=Math.max(.85,Math.min(1.15,(s.habit.tempo||1)*.75+.25*q.length*1000/(v.active*6)));
      const naturalWait=globalThis.StandardSkills?.captureWait?.(q,decision,options)??decision.wait;
      const wait=(action==='stop'||action==='pause'||action==='ack'&&v.overlap)?280:fixed||
        (Number.isFinite(naturalWait)?Math.max(240,naturalWait+offset):5000);
      v.timer=setTimeout(()=>{
        if(!current())return;
        this.reset(s);
        if(action==='stop'||action==='pause')this.ui.stop(q);
        else if(command||(action!=='ack'||interrupt)&&(fixed||decision.state!=='thinking')){
          if(v.overlap&&config.barge==='queue'&&this.ui.busy())this.ui.queue(q);
          else this.ui.submit(q);
        }
        else this.ui.idle();
      },Math.max(0,wait-v.quiet));
    }catch(e){
      if(!current()||e.name==='AbortError')return;
      this.reset(s);this.ui.error(e.message);this.ui.idle();
    }
  }
  static wave(frames,rate) {
    const n=frames.reduce((total,a)=>total+a.length,0);
    const bytes=new ArrayBuffer(44+n*2),view=new DataView(bytes);
    const word=(i,s)=>[...s].forEach((c,k)=>view.setUint8(i+k,c.charCodeAt(0)));
    const u32=(i,v)=>view.setUint32(i,v,true),u16=(i,v)=>view.setUint16(i,v,true);
    word(0,'RIFF');u32(4,36+n*2);word(8,'WAVEfmt ');u32(16,16);
    u16(20,1);u16(22,1);u32(24,rate);u32(28,rate*2);u16(32,2);u16(34,16);
    word(36,'data');u32(40,n*2);
    const dest=new Int16Array(bytes,44);
    let i=0;
    for(const part of frames)for(const x of part)dest[i++]=Math.max(-32768,Math.min(32767,Math.round(x*32767)));
    return bytes;
  }
}
