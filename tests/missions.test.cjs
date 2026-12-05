const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const rules=require('../mission-rules');
const {controller,copy}=require('../local-match-save');
const asset={squareType:'asset',assetId:1};
const players=()=>Array.from({length:4},(_,i)=>({name:'P'+i,characterId:i+1,money:100000,magicPower:1000,position:139,inventory:[],magic:[1],assets:[]}));
function extract(file,signature) {
 const source=fs.readFileSync(require.resolve('../'+file),'utf8'),start=source.indexOf(signature);assert.ok(start>=0,signature);
 const body=source.indexOf('{',start);let level=1,end=body+1;
 for(;level&&end<source.length;end++){if(source[end]==='{')level++;if(source[end]==='}')level--;}
 return source.slice(start,end);
}
test('existing mission conditions remain isolated for all four players',()=>{
 const p=players();assert.equal(rules.record(p[0],'asset-purchased',asset),false);p.forEach(rules.unlock);
 const cases=[['asset-purchased',asset],['monster-defeated',{squareType:'monster',boss:false,hp:0}],['power-purchased',{squareType:'magic_shop',amount:50}],['dividend-paid',{turn:6,amount:1000}]];
 cases.forEach(([event,data],i)=>{assert.equal(rules.record(p[i],event,data),true);assert.equal(rules.record(p[i],event,data),false);assert.equal(rules.list(p[i]).filter(t=>t.ready).length,1)});
 for(let i=0;i<4;i++){assert.equal(rules.list(p[i])[i].ready,true);assert.equal(rules.unlock(p[i]),false);}
});
test('bosses, fleeing, treasure battles, other power amounts, zero/Ponzi dividends do not count',()=>{
 const p=players()[0];rules.unlock(p);
 for(const [event,data] of [ ['asset-purchased',{...asset,squareType:'treasure'}],['asset-purchased',{...asset,assetId:0}],
 ['monster-defeated',{squareType:'monster',boss:true,hp:0}],['monster-defeated',{squareType:'monster',boss:false,hp:1}],['monster-defeated',{squareType:'treasure',boss:false,hp:0}],
 ['power-purchased',{squareType:'magic_shop',amount:500}],['power-purchased',{squareType:'shop',amount:50}],['dividend-paid',{turn:6,amount:0}],['dividend-paid',{turn:5,amount:1000}],['ponzi-paid',{turn:6,amount:1000}] ]) assert.equal(rules.record(p,event,data),false);
 assert.equal(rules.list(p).filter(t=>t.ready).length,0);
});
test('claim changes money once, preserves other players and removes claimed rows across JSON reload',()=>{
 const p=players();p.forEach(rules.unlock);rules.record(p[2],'asset-purchased',asset);
 assert.equal(rules.claim(p[0],'asset'),null);assert.equal(rules.claim(p[2],'unknown'),null);
 const reward=rules.definitions[0].reward;assert.deepEqual(rules.claim(p[2],'asset'),{id:'asset',amount:reward});
 for(let i=0;i<50;i++)assert.equal(rules.claim(p[2],'asset'),null);
 const reloaded=copy(p);assert.equal(rules.claim(reloaded[2],'asset'),null);assert.equal(rules.unlock(reloaded[2]),false);
 assert.equal(rules.list(reloaded[2]).length,rules.definitions.length-1);assert.deepEqual(p.map(t=>t.money),[100000,100000,100000+reward,100000]);
});
test('corrupt records and unsafe balances cannot clear a marker or grant rewards',()=>{
 const p=players()[0];rules.unlock(p);rules.record(p,'asset-purchased',asset);p.money=Number.MAX_SAFE_INTEGER;
 assert.equal(rules.claim(p,'asset'),null);assert.equal(p.missions.claimed.asset,undefined);
 p.missions.progress.asset=999;assert.equal(rules.state(p),null);assert.equal(rules.unlock(p),false);assert.equal(rules.claim(p,'asset'),null);
});
test('seven missions pay 10000G each and old claimed records cannot be claimed at the new rate',()=>{
 assert.equal(rules.definitions.length,7);assert.ok(rules.definitions.every(t=>t.reward===10000));
 const legacy={money:105000,missions:{version:1,unlocked:true,progress:{asset:1,power:1},claimed:{asset:true}}};
 assert.ok(rules.state(legacy));assert.equal(rules.unlock(legacy),false);assert.equal(rules.claim(legacy,'asset'),null);
 assert.equal(legacy.money,105000);assert.ok(rules.list(legacy).filter(t=>['item','magic','detail'].includes(t.id)).every(t=>!t.ready));
 assert.equal(rules.claim(legacy,'power').amount,10000);assert.equal(legacy.money,115000);
});
test('new purchase and long-press conditions reject wrong stores, invalid products and non-opening gestures',()=>{
 const p=players()[0];rules.unlock(p);
 for(const [event,data] of [['item-purchased',{squareType:'treasure',itemId:1}],['item-purchased',{squareType:'shop',itemId:0}],['magic-purchased',{squareType:'shop',magicId:2}],['magic-purchased',{squareType:'magic_shop',magicId:-1}],['square-detail-opened',{input:'tap',opened:true,squareId:139}],['square-detail-opened',{input:'contextmenu',opened:true,squareId:139}],['square-detail-opened',{input:'long-press',opened:false,squareId:139}]])assert.equal(rules.record(p,event,data),false);
 for(const [event,data] of [['item-purchased',{squareType:'shop',itemId:1}],['magic-purchased',{squareType:'magic_shop',magicId:2}],['square-detail-opened',{input:'long-press',opened:true,squareId:139}]]){assert.equal(rules.record(p,event,data),true);assert.equal(rules.record(p,event,data),false);}
 assert.deepEqual(rules.list(p).filter(t=>t.ready).map(t=>t.id),['item','magic','detail']);
});
test('real store purchase credits item/spell missions only after an affordable, valid successful purchase',async()=>{
 for(const category of ['item','magic']){
 const player=players()[0];rules.unlock(player);let checkpoints=0;
 const ctx={window:{Missions:{record:rules.record}},mapData:[{id:139,type:category==='item'?'shop':'magic_shop'}],ITEM_CONTENTS:{2:{price:1000,rank:1},99:{price:1,rank:99}},MAGIC_CONTENTS:{2:{price:1000}},marketPrice:v=>v,addItem(p,id){p.inventory.push(id)},runtime:{canAct:()=>true,turn:()=>7,update(){},render(){},checkpoint(){checkpoints++},event(){throw Error('purchase error')}},console};
 const buy=vm.runInNewContext('('+extract('commerce-panels.js','async function purchase(player,category,id)')+')',ctx);
 player.money=999;assert.equal(await buy(player,category,2),false);assert.equal(rules.list(player).find(t=>t.id===category).ready,false);
 player.money=100000;assert.equal(await buy(player,category,999),false);if(category==='item')assert.equal(await buy(player,category,99),false);
 assert.equal(await buy(player,category,2),true);assert.equal(player.money,99000);assert.equal(rules.list(player).find(t=>t.id===category).ready,true);assert.equal(checkpoints,1);
 if(category==='magic'){assert.equal(await buy(player,category,2),false);assert.deepEqual([...player.magic],[1,2]);}else assert.deepEqual([...player.inventory],[2]);
 }
});
test('the real map detail handler records only a displayed long-press opening and saves the current phase',()=>{
 const src=fs.readFileSync(require.resolve('../game'),'utf8'),start=src.indexOf('const showSquareDetailForNode = function (input)'),end=src.indexOf('\nnode.addEventListener("contextmenu"',start),handler=src.slice(start,end).replace('const showSquareDetailForNode =','globalThis.openDetail =');
 for(const [input,display,moving,expected]of [['long-press','flex',false,true],['long-press','none',false,false],['contextmenu','flex',false,false],['long-press','flex',true,false]]){
 const player=players()[0];rules.unlock(player);const saves=[],panel={style:{display:'none'}};
 const ctx={window:{isSquareMovementInProgress:false,showSquareDetail(){panel.style.display=display},Missions:{record:rules.record}},node:{classList:{contains:()=>false}},square:{id:139},players:[player],currentPlayer:0,diceMovementState:{active:moving},localSave:{checkpoint:phase=>saves.push(phase)},document:{querySelectorAll:()=>[],querySelector:()=>null,getElementById:()=>panel}};
 vm.createContext(ctx);vm.runInContext(handler,ctx);ctx.openDetail(input);
 assert.equal(rules.list(player).find(t=>t.id==='detail').ready,expected||moving);assert.deepEqual(saves,expected||moving?[moving?'movement':'ready']:[]);
 }
});
test('existing save controller commits balance and claim together, including write failure/retry and resume',async()=>{
 let disk,fail=false;const store={read:async()=>copy(disk),write:async next=>{if(fail)throw Error('offline storage failure');disk=copy(next);return true}};
 const state={players:players(),maxTurns:30,currentTurn:7,currentPlayer:0,remainingSteps:0,boss:{id:2,hp:800,squareId:45,defeatedCount:1},assetOwners:{},dividends:{lastDividendTurn:6,wealthHistory:[]},world:{},flows:{}};
 const p=state.players[0];rules.unlock(p);rules.record(p,'asset-purchased',asset);
 const save=controller({store,onError:()=>{}});await save.start(state);const reward=rules.claim(p,'asset').amount;
 fail=true;assert.equal(await save.checkpoint(state,{phase:'ready'}),false);
 assert.equal(disk.state.players[0].money,100000);assert.equal(disk.state.players[0].missions.claimed.asset,undefined);
 fail=false;assert.equal(await save.checkpoint(state,{phase:'ready'}),true);
 const restored=await controller({store}).read();assert.equal(restored.state.players[0].money,100000+reward);assert.equal(restored.state.players[0].missions.claimed.asset,true);
 assert.equal(rules.claim(restored.state.players[0],'asset'),null);
});
test('real dividend credit records only positive asset income and repeated views cannot pay again; module removal is safe',()=>{
 for(const enabled of [true,false]){
 const p=players();p.forEach(rules.unlock);let next,records=0;
 const ctx={window:{Missions:enabled?{record(player,event,data){records++;rules.record(player,event,data)}}:undefined},DIVIDEND_CYCLE:6,calculateAssetDividend:player=>player===p[0]?1000:0,resetMarketSeason(){},DividendHistory:{recordRound(){},presentation(){return {}}},DividendPresentation:{show(summary,remote,advance){next=advance}}};
 vm.runInNewContext(fs.readFileSync(require.resolve('../dividend-offline'),'utf8'),ctx);
 ctx.window.OfflineDividends.show(p,6,()=>{},()=>{},30);assert.equal(p[0].money,100000);next();assert.equal(p[0].money,101000);next();assert.equal(p[0].money,101000);
 assert.equal(rules.list(p[0]).find(t=>t.id==='income').ready,enabled);assert.equal(rules.list(p[1]).find(t=>t.id==='income').ready,false);assert.equal(records,enabled?4:0);
 }
});
test('real asset purchase callback records successful ownership only, with or without mission module',async()=>{
 for(const enabled of [true,false]){
 const player=players()[0];rules.unlock(player);let refreshes=0;
 const ctx={player,playerIndex:0,currentTurn:7,square:{type:'asset'},ASSET_CONTENTS:{1:{price:30000,owner:null}},ASSET_BOXES:{},canLocalPurchaseAsset:()=>true,marketPrice:v=>v,DividendHistory:{recordPurchase(){}},updatePlayerStatusUI(){},renderPlayers(){},activeAssetPurchaseView:null,refresh(){refreshes++},createOnlineSyncEventId(){},console,showEventPopup(){throw Error('unexpected purchase error')}};
 ctx.window={Missions:enabled?{record:rules.record}:undefined,GameSE:{play:()=>Promise.resolve()}};
 const method=extract('game.js','async onBuy(assetId, buyButton)');const buy=vm.runInNewContext('({'+method+'}).onBuy',ctx);
 assert.equal(await buy(999),false);assert.equal(rules.list(player)[0].ready,false);
 assert.equal(await buy(1),true);assert.equal(player.money,70000);assert.equal(ctx.ASSET_CONTENTS[1].owner,0);assert.equal(rules.list(player)[0].ready,enabled);
 assert.equal(await buy(1),false);assert.equal(refreshes,1);
 }
});
test('real magic store records only an affordable +50 power purchase',async()=>{
 for(const amount of [50,500,5000]){
 const player=players()[0];rules.unlock(player);let checkpoints=0;
 const ctx={window:{Missions:{record:rules.record}},mapData:[{id:139,type:'magic_shop'}],POWER_CONTENTS:{1:{price:1000,effect:'魔力＋'+amount}},runtime:{canAct:()=>true,update(){},render(){},checkpoint(){checkpoints++},event(){throw Error('purchase error')}},console};
 const buy=vm.runInNewContext('('+extract('commerce-panels.js','async function purchase(player,category,id)')+')',ctx);
 player.money=999;assert.equal(await buy(player,'power',1),false);assert.equal(rules.list(player)[2].ready,false);
 player.money=100000;assert.equal(await buy(player,'power',1),true);assert.equal(player.magicPower,1000+amount);assert.equal(player.money,99000);assert.equal(rules.list(player)[2].ready,amount===50);assert.equal(checkpoints,1);
 }
});
test('real battle completion records only defeated normal monsters on a monster square and once per reward flow',()=>{
 for(const scenario of [{hp:0,boss:false,type:'monster',reward:true,ready:true},{hp:10,boss:false,type:'monster',reward:true,ready:false},{hp:0,boss:true,type:'monster',reward:true,ready:false},{hp:0,boss:false,type:'treasure',reward:true,ready:false},{hp:0,boss:false,type:'monster',reward:false,ready:false}]){
 const player=players()[0];rules.unlock(player);let received=0;
 const ctx={activeBattle:{player,monsterHP:scenario.hp,isBoss:scenario.boss,monster:{}},window:{Missions:{record:rules.record},getCurrentTurn:()=>7,finishTurn(){}},mapData:[{id:139,type:scenario.type}],showRewardPopup(){received++},hideLayer(){}};
 const finish=vm.runInNewContext('('+extract('battle-ui.js','function finishBattleNow(giveReward)')+')',ctx);finish(scenario.reward);finish(scenario.reward);
 assert.equal(rules.list(player)[1].ready,scenario.ready);assert.equal(received,scenario.reward?1:0);
 }
});
test('real first-boss ceremony unlocks everyone after receipts, while later bosses preserve existing claims',async()=>{
 for(const defeated of [0,1]){
 const p=players();if(defeated){p.forEach(rules.unlock);rules.record(p[0],'asset-purchased',asset);rules.claim(p[0],'asset');}
 let unlocks=0;
 const ctx={players:p,bossDefeatedCount:defeated,currentBossId:defeated+1,currentBossSquareId:7,previousBossSquareId:null,bossFirstPlayer:p[0],bossRewardGiven:false,activeBattle:{},BOSS_CONTENTS:{1:{hp:3000},2:{hp:3500},3:{hp:5000}},document:{querySelector:()=>null},console,
 BossCeremonyRules:{...require('../boss-ceremony-rules'),farthestPlayer:()=>null},getCurrentBossRewards:()=>({}),setupBGM(){},bossVictoryBGM:{},bossVictoryBGMGain:1,setBossVictoryBGMGain(){},
 BossAftermath:{async show(){if(!defeated)assert.equal(rules.state(p[0]),null)}},BossOpening:{async show(){}},selectBossSquare:async()=>({id:8}),renderMap(){},renderPlayers(){},updatePlayerStatusUI(){},hideLayer(){},resumeMapBGM(){},finishTurn(){},showEventPopup(){throw Error('boss ceremony failed')},Missions:{unlock(all){unlocks++;all.forEach(rules.unlock)}}};ctx.window=ctx;
 const run=vm.runInNewContext('('+extract('battle-ui.js','async function showOfflineBossAftermath(player, boss)')+')',ctx);await run(p[2],ctx.BOSS_CONTENTS[ctx.currentBossId]);
 assert.equal(unlocks,defeated?0:1);assert.ok(p.every(player=>rules.state(player)));if(defeated)assert.equal(p[0].missions.claimed.asset,true);
 }
});
