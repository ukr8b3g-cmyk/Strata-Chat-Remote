importScripts('extract.js');
let live;
function label(tabId,text,title){
 chrome.action.setBadgeText({tabId,text}).catch(()=>{});
 chrome.action.setTitle({tabId,title}).catch(()=>{});
}
function stop(s,msg){
 if(!s||live!==s)return;
 live=null;s.port.disconnect();
 label(s.id,msg?'!':'',msg||'ページを共有');
}
chrome.tabs.onRemoved.addListener(id=>{if(live?.id===id)stop(live)});
chrome.tabs.onUpdated.addListener((id,c)=>{if(live?.id===id&&(c.status==='loading'||c.url))stop(live)});
chrome.action.onClicked.addListener(async tab=>{
 if(live){const same=live.id===tab.id;stop(live);if(same)return}
 const id=tab.id;
 if(!/^https?:/.test(tab.url||''))return label(id,'!','通常のWebページでお試しください');
 const port=chrome.runtime.connectNative('jp.strata.standard.share');
 const s=live={port,id};
 port.onDisconnect.addListener(()=>{const err=chrome.runtime.lastError;stop(s,err?'受信口を確認してください。別の共有も終了してください。':'')});
 async function read(){
  try{
   const [row]=await chrome.scripting.executeScript({target:s.doc?{tabId:id,documentIds:[s.doc]}:{tabId:id},func:extractPage});
   if(live!==s)return;
   if(!row.documentId||!row.result||s.doc&&(s.selected||row.result.selected))return stop(s);
   s.doc=row.documentId;s.selected=row.result.selected;
   port.postMessage(row.result);
   label(id,'ON','Strata Chat の「画面共有 → Edge本文」で受信。再クリックで停止');
  }catch{stop(s,'このページを取得できません。画面を1枚共有してください')}
 }
 port.onMessage.addListener(m=>{if(m.closed)return stop(s);if(m.read)void read()});
 await read();
});
