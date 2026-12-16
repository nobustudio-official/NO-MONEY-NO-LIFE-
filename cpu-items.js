/* Item planning uses public inventories and distances; execution stays in the item UI. */
(function(){
 'use strict';
 const plans=new WeakMap(),attempts=new WeakMap(),readBooks=new WeakMap();
 const itemId=entry=>Number(typeof entry==='object'?entry?.id:entry);
 function memory(player){const stamp=String(window.getCurrentTurn?.());let m=attempts.get(player);if(!m||m.stamp!==stamp){m={stamp,ids:new Set()};attempts.set(player,m);}return m;}
 function plan(player,context){
  if(player.underground||player.itemSealedThisTurn)return null;
  const memoryForTurn=memory(player);if(memoryForTurn.ids.size>=3)return null;
  const opponents=context.players.filter(p=>p!==player&&!p.underground&&!p.disadvantageImmunityActive);
  const distance=context.distance(player.position),healthy=Number(player.money)>=40000;
  const entries=(player.inventory||[]).map(itemId).map(id=>({id,item:ITEM_CONTENTS[id]})).filter(c=>c.item&&!memoryForTurn.ids.has(c.id));
  const candidates=entries.map(({id,item})=>{
   let score=0;
   if(item.category==='move'&&healthy&&distance>=3)score=35-Math.abs((Number(item.diceCount)||2)*3.5-distance);
   if(id===8&&distance<=6&&healthy)score=75;
   if(id===14&&distance>6&&healthy)score=70;
   if(id===20&&distance>35)score=15;
   if(id===23&&opponents.some(p=>context.distance(p.position)<=3)&&distance>8)score=40;
   if(id===24&&healthy){const best=Math.min(...SpecialItemRules.destinations.map(d=>context.distance(d.id)));if(best+8<distance)score=65;}
   if(id===25&&SpecialItemRules.average(context.players)>Number(player.money)+15000)score=65;
   if(id===26&&opponents.some(p=>(p.inventory||[]).some(e=>ITEM_CONTENTS[itemId(e)]?.category!=='passive')))score=40;
   if(id===28&&entries.some(e=>e.item.category==='move'&&Number(e.item.diceCount)>=2)&&distance>10&&!context.nextAllSix)score=85;
   if(id===31&&!player.disadvantageImmunityActive&&Number(player.money)>30000)score=90;
   if(id===29)score=80;
   if(id===32&&entries.some(e=>e.id!==32&&e.item.duplicable!==false&&Number(e.item.rank)<99&&Number(e.item.price)>=50000))score=80;
   if([13,19].includes(id)&&opponents.some(p=>Number(p.money)>30000))score=50;
   if(id===17&&opponents.some(p=>(p.inventory||[]).length>=2))score=45;
   if(id===18&&opponents.some(p=>(p.magic||[]).length>=2))score=45;
   if(id===21&&opponents.some(p=>(p.inventory||[]).length>0))score=45;
   if(id===22&&opponents.some(p=>(p.assets||[]).length>0))score=55;
   if([30,33].includes(id)&&!(readBooks.get(player)||new Set()).has(id))score=95;
   // Bridge collapse and indiscriminate warps are held if no clear advantage is known.
   return {id,score};
  }).filter(c=>c.score>0).sort((a,b)=>b.score-a.score||a.id-b.id);
  return candidates[0]||null;
 }
 function prepare(player,candidate){plans.set(player,candidate.id);}
 function command(player,rows){
  const id=plans.get(player),row=rows.find(r=>Number(r.id)===id&&r.useButton?.cpuUse&&!r.useButton.disabled);
  if(!row||memory(player).ids.has(id))return null;
  return {id:'use:'+id,run:()=>{
   memory(player).ids.add(id);plans.delete(player);
   if([30,33].includes(id)){if(!readBooks.has(player))readBooks.set(player,new Set());readBooks.get(player).add(id);}
   return row.useButton.cpuUse();
  }};
 }
 window.CpuItems=Object.freeze({plan,prepare,command});
})();
