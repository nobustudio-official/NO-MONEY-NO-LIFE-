/* Optional CPU memory. Only public prices and books actually read by this CPU. */
(function(root,factory){const api=factory(root,typeof module==='object'&&module.exports?require('./cpu-rules'):root.CpuRules);if(typeof module==='object'&&module.exports)module.exports=api;else root.CpuStrategy=api;})(typeof window==='undefined'?globalThis:window,function(root,rules){
 'use strict';let runtime={};
 function attach(context){runtime=context||{};}
 function info(player){
  const turn=Number(runtime.turn?.()??root.getCurrentTurn?.())||1,maxTurns=Number(runtime.maxTurns?.())||300;
  const exponent=Number(runtime.marketExponent?.()??root.OfflineDividends?.marketExponent?.())||0;
  const saved=player?.cpuKnowledge?.forecast;
  const forecast=saved&&['boom','crash'].includes(saved.kind)&&Number.isInteger(saved.turn)&&saved.turn>=turn?{kind:saved.kind,turn:saved.turn}:null;
  return {turn,maxTurns,multiplier:2**exponent,forecast};
 }
 function learnBook(player,itemId,context){
  if(!rules.isCpu(player)||root.onlineGame?.isOnline)return;
  const knowledge=player.cpuKnowledge&&typeof player.cpuKnowledge==='object'?player.cpuKnowledge:{};
  if(Number(itemId)===33)knowledge.fakeBook=true;
  else if(Number(itemId)===30&&['boom','crash'].includes(context.marketOutcomeAt18)&&Number.isInteger(context.marketEventTurn))knowledge.forecast={kind:context.marketOutcomeAt18,turn:context.marketEventTurn};
  player.cpuKnowledge=knowledge;
 }
 function observe(player,{turn,bossId,position,distance}){
  let plan=player.cpuPlan;
  if(!plan||plan.bossId!==bossId||!Array.isArray(plan.landings))plan={bossId,landings:[],stagnant:0};
  if(plan.turn!==turn){const previous=plan.landings.at(-1);plan.stagnant=previous&&distance>=previous.distance?(Number(plan.stagnant)||0)+1:0;plan.landings.push({position,distance});plan.landings=plan.landings.slice(-6);plan.turn=turn;}
  if(rules.isCpu(player))player.cpuPlan=plan;
  return plan;
 }
 function visits(player,id){return (player.cpuPlan?.landings||[]).filter(row=>Number(row.position)===Number(id)).length;}
 function bookBid(player,book,index){
  const economy=info(player),knowledge=player?.cpuKnowledge;
  const known=Number(book?.itemId)===33?knowledge?.fakeBook:Boolean(knowledge?.forecast&&['boom','crash'].includes(knowledge.forecast.kind));
  return rules.bookBid({...economy,money:Number(player.money),assetValue:runtime.assetValue?.(player)||0,known,remaining:book?.remaining?.[index]??0,underground:Boolean(player.underground)});
 }
 function saleAsset(player){
  const economy=info(player),policy=rules.shopPolicy(economy),plan=player.cpuPlan;
  if(plan?.saleTurn===economy.turn)return null;
  const crash=economy.forecast?.kind==='crash'&&economy.forecast.turn-economy.turn<=2;
  if(!crash&&(economy.multiplier<=1||Number(player.money)>=policy.reserve))return null;
  const catalog=runtime.assets?.()||{},owned=new Set((player.assets||[]).map(Number));
  const protectedIds=new Set(Object.values(runtime.boxes?.()||{}).filter(box=>box.contents?.length&&box.contents.every(id=>owned.has(Number(id)))).flatMap(box=>box.contents.map(Number)));
  return [...owned].filter(id=>catalog[id]&&!protectedIds.has(id)).sort((a,b)=>Number(catalog[a].yield)-Number(catalog[b].yield)||Number(catalog[a].price)-Number(catalog[b].price)||a-b)[0]??null;
 }
 function markSale(player){if(!rules.isCpu(player))return;player.cpuPlan||={landings:[]};player.cpuPlan.saleTurn=info(player).turn;}
 return Object.freeze({attach,info,learnBook,observe,visits,bookBid,saleAsset,markSale});
});
