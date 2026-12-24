const {chromium}=require('playwright-core'),cp=require('node:child_process'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(process.argv[2]),env={...process.env,LOCALAPPDATA:path.dirname(root)};
const py=path.join(root,'runtime','python.exe');
const server=cp.spawn(py,['-B','-X','utf8','-c',"import app,runpy,pathlib,sys;assert pathlib.Path(app.__file__).parent==pathlib.Path.cwd();runpy.run_path(sys.argv[1])",path.resolve('tests/mock.py')],{env,cwd:root,stdio:['pipe','pipe','inherit']});
let browser;
(async()=>{
 const url=await new Promise((resolve,reject)=>{server.stdout.once('data',x=>resolve(x.toString().trim()));server.on('exit',()=>reject(Error('server exited')))});
 browser=await chromium.launch({channel:'msedge',args:['--disable-gpu']});
 const p=await browser.newPage(),errors=[];
 p.on('pageerror',e=>{errors.push(e.message);console.error(e.stack)});p.setDefaultTimeout(12000);
 await p.goto(url);await p.waitForFunction(()=>!!config);
 await p.click('#connection');await p.click('#editConnection');const port=await p.inputValue('#port');
 await p.click('#useLan');await p.fill('#address','http://127.0.0.1:'+port+'/v1');
 assert.equal(await p.inputValue('#port'),port);
 await p.fill('#secret','mock-12345');await p.click('#saveKey');await p.waitForFunction(()=>config.saved&&!$('network').open);
 await p.reload();await p.waitForFunction(()=>$('model').value);
 await p.click('#connection');await p.click('#editConnection');await p.click('#useLan');await p.fill('#address','192.168.1.55');await p.click('#check');
 await p.waitForFunction(()=>$('result').textContent.includes('再入力'));
 await p.fill('#address','https://example.org/v1');await p.click('#check');await p.waitForFunction(()=>$('result').className==='warn');
 for(const width of [1280,390]){
  await p.setViewportSize({width,height:800});
  await p.click('#setupLang');
  assert.equal(await p.innerText('#saveKey'),'Test & save');
  await p.screenshot({path:(process.env.TEST_UI_DIR||'build')+'/connection-en-'+width+'.png'});
  await p.click('#setupLang');
  await p.click('#useHere');await p.screenshot({path:(process.env.TEST_UI_DIR||'build')+'/connection-'+width+'.png'});
  await p.click('#openPacks');await p.waitForFunction(()=>$('packList').children.length===11);
  await p.click('#diagnose');await p.waitForFunction(()=>!$('copyDiag').disabled);
  assert.match(await p.innerText('#diagnostic'),/Strata API  接続済み/);
  await p.screenshot({path:(process.env.TEST_UI_DIR||'build')+'/components-'+width+'.png'});
  assert.ok(await p.evaluate(()=>['network','packs'].every(id=>$(id).scrollWidth<=$(id).clientWidth+1)));
  await p.click('#packs [data-close]');
 }
 assert.deepEqual(errors,[]);console.log('PASS embedded runtime, URL, credential isolation, reconnect, diagnostics, 390/1280');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{server.stdin.end();await browser?.close()})
