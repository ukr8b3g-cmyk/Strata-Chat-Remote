const fs=require('node:fs'),assert=require('node:assert/strict');
module.exports=async(p,click,save)=>{
 const dir='tests/results/eco/',variant=process.env.TEST_ECO;
 fs.mkdirSync(dir,{recursive:true});p.setDefaultTimeout(8000);
 await p.waitForFunction(()=>config?.saved&&$('model').value);
 if(variant==='checks')return require('./eco_checks.cjs')(p,click,save);
 const enabled=variant==='on';
 const items=await p.evaluate(async enabled=>{
  const rows=[],original=window.fetch;
  window.fetch=(url,opt)=>{
   if(url!=='/chat')return original(url,opt);
   rows.at(-1).calls.push(JSON.parse(opt.body));
   return Promise.resolve(new Response('{"text":"お知らせです。"}\n{"done":true}\n'));
  };
  if(enabled)await ecoUI.toggle(true);
  opts.autoName=true;opts.autoReadText=false;opts.memoryMode='manual';opts.memRemote=true;
  for(const q of ['こんにちは','メインPCのGPU型番を一言で教えて。','猫の名前は何だっけ？','締切は5月です。訂正、7月です。最新の締切を一言で。','30分後に休憩を知らせて','明日の朝9時に会議を知らせて','「牛乳を買う」とメモして','メモを見せて','昨日作った画像を見せて','登録フォルダーの中身を見せて']){
   select(null);input(q);const row={q,calls:[]};rows.push(row);
   const start=performance.now();const result=await send();
   row.ms=performance.now()-start;row.reply=result?.content;
  }
  window.fetch=original;return rows;
 },enabled);
 fs.writeFileSync(dir+variant+'.json',JSON.stringify(items,null,1));
 console.log(variant,items.map(r=>r.calls.length),items.map(r=>r.reply?.slice(0,25)));
 if(enabled)assert.deepEqual(items.map(r=>r.calls.length),[1,1,1,1,0,0,0,0,0,0]);
};
