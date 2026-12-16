/* Local CPU policy. Inputs contain legal, publicly observable choices only. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.CpuRules=api;})(typeof window==='undefined'?globalThis:window,function(){
 'use strict';
 const isCpu=player=>player?.controlType==='cpu';
 function choose(decision){
  const choices=(decision.choices||[]).filter(choice=>choice.enabled!==false);
  if(!choices.length)return null;
  if(decision.kind==='movement')return choices.slice().sort((a,b)=>(b.score||0)-(a.score||0)||a.id.localeCompare(b.id))[0];
  if(decision.kind==='battle'){
   const attacks=choices.filter(c=>c.id.startsWith('magic:')&&c.cost<=decision.money);
   if(attacks.length)return attacks.sort((a,b)=>Math.min(b.damage,decision.hp)-Math.min(a.damage,decision.hp)||a.cost-b.cost)[0];
   return choices.find(c=>c.id==='escape')||null;
  }
  if(decision.kind==='shop'){
   const budget=Math.min(100000,Math.max(0,decision.openingMoney*.4)),reserve=20000;
   const buys=choices.filter(c=>c.purchase&&c.price>0&&c.price<=decision.money-reserve&&c.price<=budget-decision.spent&&c.useful!==false);
   buys.sort((a,b)=>(b.priority||0)-(a.priority||0)||a.price-b.price);
   return buys[0]||choices.find(c=>c.id==='close')||null;
  }
  return choices.slice().sort((a,b)=>(b.priority||0)-(a.priority||0))[0];
 }


 function canChallenge(money,costs){
  const minimum=Math.min(...costs.filter(Number.isFinite));
  return Number.isFinite(minimum)&&Number(money)>=Math.max(10000,minimum*3);
 }
 function destination(info){
  let bonus=0;
  if(info.type==='asset'&&info.canBuyAsset)bonus=25;
  if(info.type==='money')bonus=info.money<40000?35:8;
  if(info.type==='job')bonus=info.money<40000?45:-5;
  if(info.type==='monster')bonus=info.money>=20000?5:-50;
  if(info.type==='magic_shop')bonus=info.money>=40000&&info.magicPower<1500?15:0;
  if(info.type==='shop')bonus=info.money>=60000?5:0;
  if(info.type==='worst')bonus=-150;
  if(info.isBoss)bonus+=(info.canFight??info.money>=20000)?100:-100;
  return bonus-3*(Number.isFinite(info.distance)?info.distance:200);
 }
 return Object.freeze({isCpu,choose,destination,canChallenge});
});
