/* Optional local-play adapter. No game state, rewards, RNG or audio is owned here. */
(function(root,factory){
 const api=factory(root);if(typeof module==='object'&&module.exports)module.exports=api;else root.CpuController=api;
})(typeof window==='undefined'?globalThis:window,function(root){
 'use strict';
 const surfaces=new Map(),providers=new Map();let session=null,serial=0;
 function visible(element){return Boolean(element?.isConnected&&!element.hidden&&element.style.display!=='none'&&element.getClientRects().length&&(!root.getComputedStyle||root.getComputedStyle(element).visibility!=='hidden'));}
 function bind(element,owner,get,options={}){if(element)surfaces.set(element,{owner,get,priority:options.priority??50,version:++serial});}
 function buttons(entries){return entries.filter(([,button])=>visible(button)&&!button.disabled&&typeof button.onclick==='function').map(([id,button,meta={}])=>({id,...meta,run:()=>button.onclick.call(button,{target:button,currentTarget:button,preventDefault(){},stopPropagation(){},stopImmediatePropagation(){}})}));}
 function provider(name,get,priority=10){providers.set(name,{get,priority});}
 function create(context,options={}){
  const rules=options.rules||root.CpuRules,now=options.now||(()=>Date.now());
  const delay=options.delay??650;let disposed=false,pending=null,consumed=null,running=false,last=null;
  function read(){
   if(disposed||context.online?.()||context.blocked?.())return null;
   const candidates=[];
   for(const [element,surface]of surfaces){
    if(!element.isConnected){surfaces.delete(element);continue;}
    if(visible(element))candidates.push({surface,priority:surface.priority});
   }
   for(const p of providers.values())candidates.push({provider:p,priority:p.priority});
   candidates.sort((a,b)=>b.priority-a.priority);
   for(const candidate of candidates){
    const s=candidate.surface;
    const d=s?s.get():candidate.provider.get();
    if(!d&&!s)continue;
    const decision=d||{choices:[]};
    const owner=decision.owner??(typeof s?.owner==='function'?s.owner():s?.owner);
    const index=Number.isInteger(owner)?owner:context.players().indexOf(owner);
    const stamp=context.stamp();
    const key=[stamp,s?.version||'provider',decision.key||'',index,(decision.choices||[]).map(c=>c.id+':'+(c.enabled!==false)).join(',')].join('|');
    return {...decision,owner:index,key,manual:decision.manual||!rules.isCpu(context.players()[index])};
   }
   return null;
  }
  function tick(){
   if(disposed||running)return;
   let d;
   try{d=read();}catch(error){console.warn('[CPU] 選択肢を確認できません:',error);return;}
   if(!d||d.manual){pending=null;last=d;return;}
   const choice=rules.choose(d);last=d;
   if(!choice||consumed===d.key){pending=null;return;}
   if(!pending||pending.key!==d.key||pending.id!==choice.id){pending={key:d.key,id:choice.id,at:now()+delay};return;}
   if(now()<pending.at)return;
   pending=null;running=true;
   Promise.resolve().then(()=>{
    if(disposed)return;
    // Validate in the execution microtask, including any queued handoff or modal.
    const current=read();
    if(!current||current.manual||current.key!==d.key)return;
    const action=(current.choices||[]).find(c=>c.id===choice.id&&c.enabled!==false);
    if(action){consumed=d.key;return action.run();}
   }).catch(error=>{
    console.error('[CPU] 操作を中断しました。手動操作で続行できます:',error);
   }).finally(()=>{running=false;});
  }
  return {tick,dispose(){disposed=true;pending=null;},inspect:()=>last&&({kind:last.kind,key:last.key,owner:last.owner,manual:last.manual,choices:last.choices?.map(c=>c.id)})};
 }
 function attach(context){
  session?.dispose();session=null;if(context.online?.()||!context.players().some(player=>root.CpuRules?.isCpu(player)))return;
  const driver=create(context);const timer=setInterval(()=>{
   if(context.alive?.()===false){api.detach();return;}driver.tick();
  },150);
  session={dispose(){clearInterval(timer);driver.dispose();},inspect:driver.inspect};
 }
 const api=Object.freeze({bind,buttons,provider,visible,create,attach,detach(){session?.dispose();session=null;},inspect:()=>session?.inspect()||null});
 return api;
});
