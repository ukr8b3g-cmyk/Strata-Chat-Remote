// Runs in the isolated extension world, only in the requested top-level document.
function extractPage(){
 const skip='input,textarea,select,option,script,style,noscript,template,iframe,[hidden],[aria-hidden="true"],[contenteditable],[role=textbox],[autocomplete],[data-private]';
 const clean=s=>s.replace(/\s+/g,' ').replace(/\b[^\s@]+@[^\s@]+\.[^\s@]+/g,'[メール]').replace(/(?:bearer\s+|(?:password|api[_ -]?key|token|パスワード)\s*[:=：]\s*)\S+/gi,'[非表示]').replace(/https?:\/\/[^\s?#]+[?#]\S+/g,m=>m.split(/[?#]/)[0]).trim();
 const sel=getSelection(),selected=!!sel&&!sel.isCollapsed;
 const root=selected?document.body:document.querySelector('main,article,[role=main]')||document.body;
 const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
 const parts=[],targets=[],seen=new Set();
 let n,len=0,count=0,block,last;
 while((n=walker.nextNode())&&++count<50000&&len<24000){
  const e=n.parentElement;
  if(!n.data.trim()||!e||e.closest(skip)||!e.checkVisibility({opacityProperty:true,visibilityProperty:true})||!e.getClientRects().length)continue;
  let t=n.data;
  if(selected){
   const r=sel.getRangeAt(0);if(!r.intersectsNode(n))continue;
   t=t.slice(n===r.startContainer?r.startOffset:0,n===r.endContainer?r.endOffset:undefined);
  }
  t=clean(t.slice(0,24000));if(!t)continue;
  const a=e.closest('a,button,[role=button],summary,h1,h2,h3');
  if(a&&!seen.has(a)&&targets.length<96){
   seen.add(a);
   const b=a.getBoundingClientRect();
   const rect=[b.left/innerWidth,b.top/innerHeight,b.right/innerWidth,b.bottom/innerHeight].map(v=>Math.round(Math.max(0,Math.min(1,v))*1000));
   let url='';
   if(!selected&&a.href)try{const u=new URL(a.href);if(/^https?:$/.test(u.protocol))url=u.origin+u.pathname.slice(0,120)}catch{}
   targets.push({label:t.slice(0,90),url,rect:rect[2]>rect[0]&&rect[3]>rect[1]?rect:null});
  }
  if(!root.contains(n))continue;
  block=e.closest('tr,p,li,h1,h2,h3,h4,section,div,pre,blockquote')||e;
  const sep=block===last?(e.closest('th,td')?' | ':' '):'\n';
  parts.push(sep+t);len+=t.length+sep.length;last=block;
 }
 return {host:location.host,selected,text:parts.join('').trim(),targets,truncated:!!n,ratio:innerWidth/Math.max(innerHeight,1)};
}
