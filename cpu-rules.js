/* Local CPU policy. Inputs contain legal, publicly observable choices only. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.CpuRules=api;})(typeof window==='undefined'?globalThis:window,function(){
 'use strict';
 const isCpu=player=>player?.controlType==='cpu';
 function choose(decision){
  const choices=(decision.choices||[]).filter(choice=>choice.enabled!==false);
  if(!choices.length)return null;
  if(decision.kind==='movement'){
   let pool=choices;
   const finite=choices.filter(c=>Number.isFinite(c.distance));
   if(decision.canFight&&finite.length){
    const nearest=Math.min(...finite.map(c=>c.distance));
    pool=finite.filter(c=>c.distance===nearest||decision.stagnant<2&&nearest>2&&c.canBuyAsset&&!c.visits&&c.distance<=nearest+1);
   }
   return pool.slice().sort((a,b)=>(b.score||0)-(a.score||0)||(a.distance??Infinity)-(b.distance??Infinity)||a.id.localeCompare(b.id))[0];
  }
  if(decision.kind==='battle'){
   const attacks=choices.filter(c=>c.id.startsWith('magic:')&&c.cost<=decision.money);
   if(attacks.length)return attacks.sort((a,b)=>Math.min(b.damage,decision.hp)-Math.min(a.damage,decision.hp)||a.cost-b.cost)[0];
   return choices.find(c=>c.id==='escape')||null;
  }
  if(decision.kind==='shop'){
   if(decision.mode==='sale-assets')return choices.find(c=>c.sellAsset&&c.assetId===decision.saleAssetId)||choices.find(c=>c.id==='close')||null;
   const opening=Number(decision.openingMoney)||0;
   const buys=choices.filter(c=>canPurchase(c,{money:decision.money,openingMoney:opening,spent:decision.spent,economy:decision.economy}));
   buys.sort((a,b)=>(b.priority||0)-(a.priority||0)||(b.yield||0)-(a.yield||0)||a.price-b.price);
   return buys[0]||choices.find(c=>c.id==='sell-assets'&&decision.saleAssetId!=null)||choices.find(c=>c.id==='close')||null;
  }
  return choices.slice().sort((a,b)=>(b.priority||0)-(a.priority||0))[0];
 }


 function canChallenge(money,costs){
  const minimum=Math.min(...costs.filter(Number.isFinite));
  return Number.isFinite(minimum)&&Number(money)>=Math.max(10000,minimum*3);
 }
 function shopPolicy(info={}){
  const multiplier=Number(info.multiplier)||1,turn=Number(info.turn)||0;
  const forecast=info.forecast,soon=forecast&&forecast.turn>=turn&&forecast.turn-turn<=3;
  let ratio=multiplier<1?.55:multiplier>1?.25:.4,cap=multiplier<1?125000:multiplier>1?70000:100000,reserve=multiplier>1?30000:20000;
  if(soon&&forecast.kind==='boom'){ratio=Math.max(ratio,.55);cap=125000;}
  if(soon&&forecast.kind==='crash'){ratio=Math.min(ratio,.2);cap=50000;}
  return {ratio,cap,reserve,waitForCrash:Boolean(soon&&forecast.kind==='crash'&&forecast.turn-turn<=1)};
 }
 function canPurchase(choice,info){
  const policy=shopPolicy(info.economy),price=Number(choice.price),budget=Math.min(policy.cap,Math.max(0,Number(info.openingMoney)*policy.ratio));
  return Boolean(choice.purchase&&price>0&&choice.useful!==false&&price<=Number(info.money)-policy.reserve&&price<=budget-(Number(info.spent)||0)
   &&!(choice.category==='asset'&&policy.waitForCrash));
 }
 function bookBid(info){
  const turn=Number(info.turn)||1,left=(Number(info.maxTurns)||turn)-turn;
  if(info.known||info.remaining<2||left<6||info.underground)return 0;
  const max=Math.min(60000,Number(info.money)*.15,Number(info.money)-40000);
  if(max<30000)return 0;
  return Math.floor(Math.min(max,Number(info.assetValue)>=100000?40000:30000)/5000)*5000;
 }
 function foremanChoice(mine){return Number(mine?.penica)>=110000&&(!mine.hasLost||mine.memo)?'challenge':'decline';}
 function undergroundDestination(flow,mine,rules){
  const endpoints=rules.reachable(mine.position,flow.previousPosition??null,flow.remaining);
  if(!endpoints.length)return null;
  const distances=new Map();
  if(!mine.memo&&Number.isInteger(mine.memoTile)){
   distances.set(mine.memoTile,0);const queue=[mine.memoTile];
   for(let i=0;i<queue.length;i++)for(const next of rules.neighbors(queue[i]))if(!distances.has(next)){distances.set(next,distances.get(queue[i])+1);queue.push(next);}
  }
  return endpoints.slice().sort((a,b)=>(distances.get(a)??0)-(distances.get(b)??0)||Number(a===mine.position)-Number(b===mine.position)||a-b)[0];
 }
 function destination(info){
  let bonus=0;const ready=info.canFight??info.money>=40000;
  if(info.type==='asset')bonus=info.canBuyAsset?(shopPolicy(info.economy).ratio>=.5?16:10):-14;
  if(info.type==='money')bonus=info.money<40000?30:3;
  if(info.type==='job')bonus=info.money<40000?40:-8;
  if(info.type==='monster')bonus=info.money>=20000?2:-50;
  if(info.type==='magic_shop')bonus=!ready?25:info.money>=40000&&info.magicPower<1500?6:-4;
  if(info.type==='shop')bonus=info.money>=60000?2:-4;
  if(info.type==='worst')bonus=-150;
  if(info.isBoss)bonus+=ready?200:-100;
  const distance=Number.isFinite(info.distance)?info.distance:200;
  return bonus-(ready?12:5)*distance-22*(Number(info.visits)||0)-(info.samePosition?18:0);
 }
 return Object.freeze({isCpu,choose,destination,canChallenge,shopPolicy,canPurchase,bookBid,foremanChoice,undergroundDestination});
});
