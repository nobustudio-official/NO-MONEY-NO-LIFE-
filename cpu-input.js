/* Physical input only. CPU commands, button states and game action locks stay intact. */
(function(root,factory){const api=factory(root);if(typeof module==='object'&&module.exports)module.exports=api;else root.CpuInput=api;})(typeof window==='undefined'?globalThis:window,function(root){
 'use strict';
 const events=['pointerdown','pointerup','pointermove','mousedown','mousemove','mouseup','click','dblclick','auxclick','contextmenu','touchstart','touchmove','touchend','wheel','keydown','keyup','keypress','beforeinput','dragstart','dragover','drop'];
 let active=null;
 // Register before the game's camera/menu listeners. Synthetic callbacks remain usable.
 for(const type of events)root.addEventListener?.(type,event=>active?.guard(event),{capture:true,passive:false});
 function create(options){
  let disposed=false,wasLocked=false,panel=null;
  function refresh(){
   if(disposed)return false;
   try{const locked=Boolean(options.locked());if(locked&&!wasLocked)options.onLock?.();wasLocked=locked;return locked;}
   catch(error){wasLocked=false;options.onError?.(error);console.warn('[CPU input]',error);return false;}
  }
  function guard(event){
   if(event.isTrusted===false&&!panel)return;
   const locked=refresh();
   // Recovery is outside the game action. Old document-level scene handlers must
   // not consume its click or advance the scene underneath it.
   if(panel?.contains(event.target)){
    if(event.type==='click'){const button=event.target.closest?.('button');if(button&&!button.disabled)button.onclick?.(event);if(event.cancelable!==false)event.preventDefault();}
    event.stopImmediatePropagation();return;
   }
   if(event.isTrusted===false||((event.ctrlKey||event.metaKey||event.altKey)&&event.type.startsWith('key'))||!locked)return;
   if(event.cancelable!==false)event.preventDefault();event.stopImmediatePropagation();
  }
  function clear(){panel?.remove();panel=null;}
  function notice(){
   if(disposed||!root.document)return;clear();
   const node=root.document.createElement('section');node.id='cpu-takeover-notice';node.setAttribute('role','status');
   node.style.cssText='position:fixed;left:50%;bottom:12px;transform:translateX(-50%);z-index:2147483000;max-width:calc(100vw - 24px);box-sizing:border-box;padding:10px 12px;border:1px solid #d1b46c;border-radius:8px;background:#122d43;color:#fff9ed;font:14px/1.5 sans-serif;box-shadow:0 3px 14px #0008;';
   const text=root.document.createElement('p');text.style.cssText='margin:0 0 6px';text.textContent='CPUを一時停止しました。このターンは手動で操作できます。';node.append(text);
   if(options.recover){
    const restore=root.document.createElement('button');restore.type='button';restore.textContent='保存地点から再開';
    restore.style.cssText='padding:5px 10px;border:1px solid #d1b46c;border-radius:6px;background:#29475e;color:#fff9ed;font:inherit;';
    const hint=root.document.createElement('small');hint.style.cssText='display:block;margin:4px 0';hint.textContent='処理が戻らない場合に使ってください。未保存の進行は戻ります。';
    restore.onclick=async()=>{if(restore.disabled)return;restore.disabled=true;try{await options.recover();}catch(error){if(panel===node)text.textContent=error.message||'保存地点を確認できませんでした。';}finally{if(panel===node)restore.disabled=false;}};
    node.append(restore,hint);
   }
   const close=root.document.createElement('button');close.type='button';close.textContent='閉じる';close.style.cssText='margin-left:8px;padding:4px;border:0;background:transparent;color:#fff9ed;font:inherit;text-decoration:underline';close.onclick=clear;node.append(close);
   root.document.body.append(node);panel=node;
  }
  return {guard,refresh,notice,clear,dispose(){disposed=true;wasLocked=false;clear();}};
 }
 function attach(options){active?.dispose();const input=create(options);active=input;return {...input,dispose(){input.dispose();if(active===input)active=null;}};}
 return Object.freeze({create,attach});
});
