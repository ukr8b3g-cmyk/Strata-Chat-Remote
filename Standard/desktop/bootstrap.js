'use strict';
// Acquire one ordered script before enabling the controls. Retry only failed
// transfers: never re-execute an application that has already started.
(()=>{
  const box=document.getElementById('openingNotice');
  const note=message=>{box.querySelector('span').textContent=message;box.classList.add('immediate')};
  const delays=[180,650];
  function open(attempt){
    const script=document.createElement('script');
    script.src='/standard.js';
    script.onerror=()=>{
      script.remove();
      if(attempt>=delays.length){
        note('画面を読み込めませんでした。Strata Chatを起動したまま、もう一度お試しください。');
        return
      }
      setTimeout(()=>open(attempt+1),delays[attempt]);
    };
    script.onload=()=>{
      if(!globalThis.strataLoaded)note('画面の準備が途中で止まりました。ページを開き直してください。');
    };
    document.head.append(script);
  }
  open(0);
})();
