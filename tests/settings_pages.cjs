const assert=require('node:assert/strict'),fs=require('node:fs');
module.exports=async(p,click,save)=>{
 const dir='tests/results/settings-pages';
 fs.mkdirSync(dir,{recursive:true});
 const shot=tag=>p.screenshot({path:dir+'/'+tag+'.png',animations:'disabled'});
 const page=async key=>{
  if(await p.isVisible('#sectionJump'))await p.selectOption('#sectionJump','pref-'+key);
  else await click('#prefNav [aria-controls="pref-'+key+'"]');
  assert.equal(await p.locator('.prefPage:visible').count(),1);
  assert.ok(await p.isVisible('#pref-'+key));
 };
 await click('#prefs');await shot('chat');
 const ids=await p.locator('.prefPage').evaluateAll(pages=>pages.map(n=>n.id.slice(5)));
 assert.equal(ids.length,14);
 assert.equal(await p.locator('#params .fields > :not(.prefPage)').count(),0);
 await p.fill('#userName','テストさん');
 await page('model');await shot('model');await p.fill('#temp','0.42');
 await page('voice');await shot('voice');
 await p.fill('#prefQuery','語尾');await shot('search');await p.keyboard.press('Enter');
 assert.ok(await p.isVisible('#ttsEnding'));
 await p.fill('#prefQuery','温度');await click('#prefResults button');
 assert.equal(await p.inputValue('#temp'),'0.42');
 await page('chat');assert.equal(await p.inputValue('#userName'),'テストさん');
 await page('keys');await p.fill('#keyNew','');await page('voice');
 await click('#params .primary');await p.waitForSelector('#keyNew:visible');await p.fill('#keyNew','N');
 await save();await click('#prefs');assert.ok(await p.isVisible('#keyNew'));
 await page('model');assert.equal(await p.inputValue('#temp'),'0.42');
 await page('chat');assert.equal(await p.inputValue('#userName'),'テストさん');
 await p.fill('#userName','取り消し');await click('#params [data-close]');await click('#prefs');assert.equal(await p.inputValue('#userName'),'テストさん');
 await p.fill('#prefQuery','該当する設定なし');await p.keyboard.press('Escape');
 assert.ok(await p.isVisible('#settings'));assert.ok(!await p.isVisible('#prefResults'));
 for(const [width,height] of [[1280,800],[960,540],[390,680],[320,568]]){
  await p.setViewportSize({width,height});
  for(const key of ids){
   await page(key);
   const geom=await p.evaluate(()=>[$('prefBody').scrollWidth-$('prefBody').clientWidth,$('settings').scrollWidth-$('settings').clientWidth,$('params').querySelector('.primary').getBoundingClientRect().bottom]);
   if(width===390&&key==='talk')await shot('narrow');
   assert.ok(geom[0]<=1&&geom[1]<=1&&geom[2]<=height,JSON.stringify({width,key,geom}));
  }
 }
 await p.setViewportSize({width:1200,height:820});await page('display');await p.check('#light');await save();
 await click('#prefs');await page('avatar');await shot('avatar-light');await click('#settings [data-close]');
 console.log('PASS pages, search, focus, validation, save/cancel, light, 14 pages x 4 sizes');
};