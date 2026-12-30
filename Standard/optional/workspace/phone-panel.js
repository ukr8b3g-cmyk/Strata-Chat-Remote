(()=>{
 // QR Model 2, version 6-L, byte mode, mask 0. Two RS blocks (68 data + 18 parity).
 function draw(text){
  const src=new TextEncoder().encode(text);
  if(src.length>134)return false;
  const bits=[],push=(v,n)=>{while(n)bits.push(v>>--n&1)};
  push(4,4);push(src.length,8);for(const b of src)push(b,8);push(0,4);
  const data=[];
  for(let i=0;i<bits.length;i+=8)data.push(bits.slice(i,i+8).reduce((v,b)=>v*2+b,0));
  for(let k=0;data.length<136;k++)data.push(k%2?17:236);
  function mul(a,b){
   let v=0;
   for(;b;b>>=1){if(b&1)v^=a;a=(a<<1)^((a&128)?285:0)}
   return v;
  }
  let g=[1];
  for(let i=0,x=1;i<18;i++,x=mul(x,2)){
   const h=[...g,0];g.forEach((v,j)=>h[j+1]^=mul(x,v));g=h;
  }
  function block(a){
   const r=a.concat(Array(18).fill(0));
   for(let i=0;i<68;i++){const f=r[i];g.forEach((x,j)=>r[i+j]^=mul(x,f))}
   return a.concat(r.slice(68));
  }
  const a=block(data.slice(0,68)),b=block(data.slice(68));bits.length=0;
  for(let i=0;i<a.length;i++){push(a[i],8);push(b[i],8)}
  const n=41,m=Array.from({length:n},()=>Array(n).fill(null));
  for(let i=0;i<n;i++)m[i][6]=m[6][i]=1-i%2;
  for(const [x,y] of [[3,3],[37,3],[3,37],[34,34]]){
   const small=x===34,r=small?2:4;
   for(let j=-r;j<=r;j++)for(let i=-r;i<=r;i++){
    const d=Math.max(Math.abs(i),Math.abs(j));
    if(m[y+j]&&x+i>=0&&x+i<n)m[y+j][x+i]=+(small?d!==1:d!==2&&d!==4);
   }
  }
  for(let i=0;i<15;i++){
   const v=0x77c4>>i&1;
   if(i<8)m[i<6?i:i+1][8]=v;else m[8][i===8?7:14-i]=v;
   if(i<8)m[8][n-i-1]=v;else m[n-15+i][8]=v;
  }
  m[n-8][8]=1;
  let k=0,up=true;
  for(let i=n-1;i>0;i-=2,up=!up){
   if(i===6)i--;
   for(let j=0;j<n;j++)for(let x=i;x>=i-1;x--){
    const y=up?n-1-j:j;
    if(m[y][x]===null)m[y][x]=(bits[k++]||0)^((x+y+1)%2);
   }
  }
  const ctx=$('phoneCanvas').getContext('2d');
  ctx.fillStyle='white';ctx.fillRect(0,0,245,245);ctx.fillStyle='black';
  m.forEach((row,y)=>row.forEach((v,x)=>{if(v)ctx.fillRect(20+x*5,20+y*5,5,5)}));
  return true;
 }
 let on=false;
 const note=t=>$('phoneNote').textContent=t;
 const action=fn=>async()=>{try{note('');await fn()}catch(e){note(message(e))}};
 async function refresh(path='status',args={}){
  const s=await api('mobile-'+path,args);
  on=s.enabled;
  $('phonePower').disabled=false;$('phonePower').textContent=on?'オフにする':'オンにする';
  $('phoneState').textContent=on?'連携オン':'連携オフ';
  $('phoneGuide').open=!on;$('phoneGrants').hidden=!on;$('phoneQR').hidden=true;
  $('phoneOrigin').disabled=on;$('phoneOrigin').placeholder='https://PC名.ネットワーク名.ts.net:'+s.https;
  $('phoneOrigin').value=s.origin;
  $('phoneCmd').textContent='tailscale serve --bg --https='+s.https+' http://127.0.0.1:'+s.port;
  const list=$('phoneDevices');list.replaceChildren();
  if(!s.devices.length)list.append(node('small','','登録端末はありません'));
  for(const d of s.devices){
   const row=node('div','row'),desc=node('div');
   desc.append(node('strong','',d.name),node('small','',(d.shared?'PCと共有':'個別履歴')+(d.switch?' · モデル変更可':'')+' · 最終操作 '+new Date(d.seen*1000).toLocaleString('ja-JP')));
   row.append(desc,button('解除',null,action(async()=>{
    if(confirm(d.name+' の登録を解除しますか？ 個別履歴には再接続できません。'))await refresh('revoke',{device:d.id});
   })));list.append(row);
  }
  note(s.problem);
 }
 $('phoneOpen').onclick=action(async()=>{$('phoneLink').showModal();await refresh()});
 $('phoneCopy').onclick=action(async()=>{await navigator.clipboard.writeText($('phoneCmd').textContent);note('コピーしました。')});
 $('phonePower').onclick=action(()=>refresh(on?'off':'enable',{origin:$('phoneOrigin').value}));
 $('phoneUpdate').onclick=action(()=>refresh());
 $('phoneInvite').onclick=action(async()=>{
  const r=await api('mobile-invite',{shared:$('phoneShare').checked,switch:$('phoneSwitch').checked,minutes:+$('phoneTTL').value});
  $('phoneCanvas').hidden=!draw(r.url);$('phoneCode').textContent=r.code;$('phoneQR').hidden=false;
  $('phoneQR').scrollIntoView({block:'nearest'});
 });
 for(const k of ['phoneShare','phoneSwitch','phoneTTL'])$(k).onchange=()=>{$('phoneQR').hidden=true};
})();
