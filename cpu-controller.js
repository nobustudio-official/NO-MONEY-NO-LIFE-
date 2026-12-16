/* Optional local-play adapter. Game callbacks retain ownership of every settlement. */
(function(root,factory){const api=factory(root);if(typeof module==='object'&&module.exports)module.exports=api;else root.CpuController=api;})(typeof window==='undefined'?globalThis:window,function(root){
 'use strict';
 const surfaces=new Map(),providers=new Map();let session=null,serial=0;
 const manualResumeKey='nmnl-cpu-manual-resume';
 function visible(element){return Boolean(element?.isConnected&&!element.hidden&&element.style.display!=='none'&&element.getClientRects().length&&(!root.getComputedStyle||root.getComputedStyle(element).visibility!=='hidden'));}
 function bind(element,owner,get,options={}){if(element)surfaces.set(element,{owner,get,priority:options.priority??50,version:++serial});}
 function buttons(entries){return entries.filter(([,button])=>visible(button)&&!button.disabled&&typeof button.onclick==='function').map(([id,button,meta={}])=>({id,...meta,run:()=>button.onclick.call(button,{target:button,currentTarget:button,preventDefault(){},stopPropagation(){},stopImmediatePropagation(){}})}));}
 function provider(name,get,priority=10){providers.set(name,{get,priority});}
 function create(context,options={}){
  const rules=options.rules||root.CpuRules,now=options.now||(()=>root.performance?.now?.()??Date.now());
  const delay=options.delay??650,timeout=options.timeout??15000;
  let disposed=false,pending=null,consumed=null,operation=null,last=null,generation=0;
  let turn=context.stamp(),paused=options.paused?turn:null,reason=options.paused?'resume':null,progressKey=null,progressAt=now();
  function syncTurn(){
   const next=context.stamp();if(next===turn)return;
   turn=next;generation++;pending=null;consumed=null;operation=null;paused=null;reason=null;last=null;progressKey=null;progressAt=now();options.onTurn?.(turn);
  }
  function manual(){return Boolean(context.manual?context.manual():context.blocked?.());}
  function suspended(){return Boolean(context.suspended?.());}
  function pause(why){
   if(disposed||paused===turn)return;
   paused=turn;reason=why;generation++;pending=null;operation=null;
   try{options.onPause?.({stamp:turn,reason:why});}catch(error){console.warn('[CPU] 手動操作への切替表示を省略しました:',error);}
  }
  function read(){
   if(disposed||context.online?.()||context.blocked?.())return null;
   const candidates=[];
   for(const [element,surface]of surfaces){if(!element.isConnected){surfaces.delete(element);continue;}if(visible(element))candidates.push({surface,priority:surface.priority});}
   for(const p of providers.values())candidates.push({provider:p,priority:p.priority});
   candidates.sort((a,b)=>b.priority-a.priority);
   for(const candidate of candidates){
    const s=candidate.surface,d=s?s.get():candidate.provider.get();if(!d&&!s)continue;
    const decision=d||{choices:[]},owner=decision.owner??(typeof s?.owner==='function'?s.owner():s?.owner);
    const index=Number.isInteger(owner)?owner:context.players().indexOf(owner);
    const key=[context.stamp(),s?.version||'provider',decision.key||'',index,(decision.choices||[]).map(c=>c.id+':'+(c.enabled!==false)).join(',')].join('|');
    return {...decision,owner:index,key,progressKey:[decision.kind||'',decision.key||'',index,(decision.choices||[]).map(c=>c.id+':'+(c.enabled!==false)).join(',')].join('|'),manual:Boolean(decision.manual||index>=0&&!rules.isCpu(context.players()[index]))};
   }
   return null;
  }
  function shouldLock(){
   if(disposed)return false;syncTurn();
   if(context.online?.()||context.alive?.()===false||paused===turn||manual()||suspended())return false;
   try{
    const decision=read();if(decision?.manual)return false;
    const index=context.activeIndex?.()??decision?.owner;
    return rules.isCpu(context.players()[index]);
   }catch(error){pause('read-error');console.warn('[CPU] 操作を手動に戻しました:',error);return false;}
  }
  function tick(){
   if(disposed)return;syncTurn();
   if(context.online?.()||context.alive?.()===false||paused===turn)return;
   if(manual()||suspended()){pending=null;last=null;progressKey=null;progressAt=now();return;}
   let d,choice;
   try{d=read();last=d;if(d?.manual){pending=null;progressKey=null;progressAt=now();return;}choice=d?rules.choose(d):null;}
   catch(error){pause('read-error');console.warn('[CPU] 操作を手動に戻しました:',error);return;}
   const voice=context.voice?.();
   const actor=context.activeIndex?.()??d?.owner,automation=rules.isCpu(context.players()[actor])||rules.isCpu(context.players()[d?.owner]);
   if(automation){
    const key=[turn,d?.progressKey||'',context.progress?.()||'',voice?.active?voice.key:''].join('|');
    if(key!==progressKey){progressKey=key;progressAt=now();}
    const limit=d?.timeout??(['battle','battle-notice','boss-opening'].includes(d?.kind)?Math.max(timeout,30000):d?.kind==='maou-dialogue'?Math.max(timeout,60000):timeout);
    if(now()-progressAt>=limit){pause(operation?'action-timeout':'no-progress');return;}
   }
   // Voice loading and playback block CPU commands only. Stalled audio still
   // reaches the same no-progress watchdog; real playback renews its deadline.
   if(automation&&voice?.active){pending=null;return;}
   // The watchdog above runs even when an action's Promise never settles.
   if(operation||!d||!choice||consumed===d.key){pending=null;return;}
   if(!pending||pending.key!==d.key||pending.id!==choice.id){pending={key:d.key,id:choice.id,at:now()+delay};return;}
   if(now()<pending.at)return;
   pending=null;const op={generation,stamp:turn};operation=op;
   Promise.resolve().then(()=>{
    if(disposed||operation!==op||op.generation!==generation)return;
    syncTurn();if(operation!==op||paused===turn||manual()||suspended()||context.voice?.()?.active)return;
    const current=read();if(!current||current.manual||current.key!==d.key)return;
    const action=(current.choices||[]).find(c=>c.id===choice.id&&c.enabled!==false);
    if(action){consumed=d.key;return action.run();}
   }).catch(error=>{if(operation===op){pause('action-error');console.error('[CPU] 操作を手動に戻しました:',error);}})
    .finally(()=>{if(operation===op)operation=null;});
  }
  function state(){syncTurn();return {stamp:turn,paused:paused===turn,reason,locked:shouldLock(),running:Boolean(operation)};}
  return {tick,shouldLock,pause,state,dispose(){disposed=true;generation++;pending=null;operation=null;},inspect:()=>{
   const status=state();return last?{kind:last.kind,key:last.key,owner:last.owner,manual:last.manual,choices:last.choices?.map(c=>c.id),...status}:status.paused?{kind:'paused',manual:true,...status}:null;
  }};
 }
 async function recover(context,driver,storage=root.sessionStorage){
  const expected=context.stamp();let timer;
  if(!driver.state().paused)throw Error('CPUの手動操作中に利用できます。');
  try{
   const saved=await Promise.race([root.LocalMatchSave.indexedDBStore(root.indexedDB).read(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('保存データを確認できませんでした。手動操作は続けられます。')),6000);})]);
   root.LocalMatchSave.validate(saved);
   if(!saved||saved.status!=='unfinished'||saved.gameId!==context.matchId?.())throw Error('この対戦の再開可能な保存データがありません。');
   if(context.stamp()!==expected||!driver.state().paused||context.alive?.()===false)throw Error('手番が変わったため、再開処理を取り消しました。');
   const stamp=`${saved.state.currentTurn}:${saved.state.currentPlayer}`;
   storage.setItem(manualResumeKey,JSON.stringify({gameId:saved.gameId,stamp}));
   root.location.reload();
  }finally{clearTimeout(timer);}
 }
 function attach(context){
  session?.dispose();session=null;if(context.online?.()||!context.players().some(player=>root.CpuRules?.isCpu(player)))return;
  let input,paused=false;const matchId=context.matchId?.();
  try{const saved=JSON.parse(root.sessionStorage?.getItem(manualResumeKey)||'null');paused=Boolean(saved&&saved.gameId===matchId&&saved.stamp===context.stamp());if(saved&&!paused)root.sessionStorage.removeItem(manualResumeKey);}catch{}
  const driver=create(context,{paused,onPause:()=>input?.notice(),onTurn:()=>{input?.clear();try{root.sessionStorage?.removeItem(manualResumeKey);}catch{}}});
  input=root.CpuInput?.attach({locked:driver.shouldLock,onLock:context.cancelInput,onError:()=>driver.pause('input-error'),recover:matchId?()=>recover(context,driver):null});
  const pulse=()=>{if(context.alive?.()===false){api.detach();return;}try{driver.tick();}catch(error){driver.pause('controller-error');console.warn('[CPU] 操作を手動に戻しました:',error);}finally{input?.refresh();}};
  const timer=setInterval(pulse,150);
  root.document?.addEventListener('visibilitychange',pulse);
  session={dispose(){clearInterval(timer);root.document?.removeEventListener('visibilitychange',pulse);driver.dispose();input?.dispose();},inspect:driver.inspect,locked:driver.shouldLock};
  if(paused)input?.notice();input?.refresh();
 }
 const api=Object.freeze({bind,buttons,provider,visible,create,attach,recover,blocksInput:()=>session?.locked()||false,detach(){session?.dispose();session=null;},inspect:()=>session?.inspect()||null});
 return api;
});
