const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const rules=require('../cpu-rules'),strategy=require('../cpu-strategy'),books=require('../guidebook-rules'),ug=require('../underground-rules');
const clone=v=>JSON.parse(JSON.stringify(v));
function economy({turn=10,maxTurns=40,multiplier=1,assets={},boxes={}}={}){strategy.attach({turn:()=>turn,maxTurns:()=>maxTurns,marketExponent:()=>Math.log2(multiplier),assets:()=>assets,boxes:()=>boxes,assetValue:p=>(p.assets||[]).reduce((n,id)=>n+(assets[id]?.price||0)*multiplier,0)});}
function actor(money=200000){return {controlType:'cpu',money,inventory:[],assets:[],magic:[1],position:1};}
test('discounts, inflation and read forecasts change budgets, with a cash reserve',()=>{
 const row={purchase:true,category:'asset',price:50000},base={money:100000,openingMoney:100000,spent:0};
 assert.equal(rules.canPurchase(row,{...base,economy:{multiplier:1}}),false);
 assert.equal(rules.canPurchase(row,{...base,economy:{multiplier:.5}}),true);
 assert.equal(rules.canPurchase({...row,price:30000},{...base,economy:{multiplier:1.5}}),false);
 assert.equal(rules.canPurchase(row,{...base,economy:{multiplier:1,turn:10,forecast:{kind:'boom',turn:12}}}),true);
 assert.equal(rules.canPurchase({...row,price:10000},{...base,economy:{turn:11,forecast:{kind:'crash',turn:12}}}),false);
 assert.equal(rules.canPurchase({...row,category:'power',price:10000},{...base,economy:{turn:11,forecast:{kind:'crash',turn:12}}}),true);
 assert.equal(rules.canPurchase({...row,price:15000},{money:30000,openingMoney:100000,spent:0,economy:{multiplier:.5}}),false);
});
test('expensive shop purchases scale with cash in each market and forecast', () => {
 const base = { money: 400000, openingMoney: 400000, spent: 0 };
 for (const [market, price] of [
  [{ multiplier: 1 }, 150000],
  [{ multiplier: .5 }, 180000],
  [{ multiplier: 1.5 }, 90000],
  [{ multiplier: 1, turn: 10, forecast: { kind: 'boom', turn: 12 } }, 180000],
  [{ multiplier: 1, turn: 10, forecast: { kind: 'crash', turn: 12 } }, 65000]
 ]) {
  const buy = { id: 'asset:1', purchase: true, category: 'asset', price };
  const close = { id: 'close' };
  const shop = { ...base, kind: 'shop', economy: market, choices: [buy, close] };
  assert.equal(rules.choose(shop), buy);
  assert.equal(rules.choose({ ...shop, spent: 100000, money: 300000 }), close);
 }
});

test('only an actually read own book supplies private forecasts; humans stay unchanged',()=>{
 economy();const p=actor(),human={controlType:'human'};assert.equal(strategy.info(p).forecast,null);
 const hidden={marketOutcomeAt18:'crash',marketEventTurn:12};strategy.learnBook(human,30,hidden);assert.equal(human.cpuKnowledge,undefined);
 strategy.learnBook(p,30,hidden);assert.deepEqual(strategy.info(p).forecast,{kind:'crash',turn:12});
 const restored=clone(p);assert.deepEqual(strategy.info(restored).forecast,{kind:'crash',turn:12});economy({turn:13});assert.equal(strategy.info(restored).forecast,null);assert.equal(strategy.bookBid(restored,{remaining:[3]},0),0);
});
test('book bids respect cash, lifetime and endgame, and never read rival offers or future outcome',()=>{
 const p=actor(300000),book={remaining:[3,3]};Object.defineProperty(book,'offers',{get(){throw Error('private rival bids');}});
 economy();assert.equal(strategy.bookBid(p,book,0),30000);assert.equal(strategy.info(p).forecast,null);
 p.money=60000;assert.equal(strategy.bookBid(p,book,0),0);p.money=300000;book.remaining[0]=1;assert.equal(strategy.bookBid(p,book,0),0);
 book.remaining[0]=3;economy({turn:38,maxTurns:40});assert.equal(strategy.bookBid(p,book,0),0);
 economy();strategy.learnBook(p,33,{});assert.equal(strategy.bookBid(p,{itemId:33,remaining:[3]},0),0);
});
test('CPU purchase uses the original prepaid trade once and can read the transferred book',()=>{
 economy();const buyer=actor(300000),seller={money:50000,inventory:[30],assets:[],magic:[]};
 const state={players:[seller,buyer],currentTurn:10,activePlayerIndex:1,guidebook:{ownerIndex:0,remaining:[3,3],requestRemaining:[2,2],offers:[],view:null}};
 const bid=strategy.bookBid(buyer,state.guidebook,1);assert.ok(bid>=books.MIN_PRICE);assert.equal(books.act(state,'offer'),true);assert.equal(books.act(state,'apply',{amount:bid}),true);assert.equal(books.act(state,'apply',{amount:bid}),false);assert.equal(buyer.money,300000-bid);
 assert.equal(books.act(state,'next',{view:'applied'}),true);state.activePlayerIndex=0;books.beginTurn(state);assert.equal(books.act(state,'sell',{buyer:1}),true);assert.equal(seller.money,50000+bid);assert.equal(buyer.money,300000-bid);assert.deepEqual(buyer.inventory,[30]);
 while(state.guidebook.view){const view=state.guidebook.view;assert.equal(books.act(state,'next',{view:view.kind,page:view.page}),true);}state.activePlayerIndex=1;assert.equal(books.act(state,'read'),true);strategy.learnBook(buyer,30,{marketOutcomeAt18:'boom',marketEventTurn:12});assert.equal(strategy.info(buyer).forecast.kind,'boom');
});
test('only surplus non-monopoly assets are sold once at high prices when justified',()=>{
 const assets={1:{price:30000,yield:50},2:{price:10000,yield:10},3:{price:20000,yield:20}};const p=actor(10000);p.assets=[1,2];
 economy({multiplier:.5,assets});assert.equal(strategy.saleAsset(p),null);economy({multiplier:1.5,assets});assert.equal(strategy.saleAsset(p),2);
 strategy.markSale(p);assert.equal(strategy.saleAsset(p),null);economy({turn:11,multiplier:1.5,assets});assert.equal(strategy.saleAsset(p),2);
 p.money=200000;assert.equal(strategy.saleAsset(p),null);strategy.learnBook(p,30,{marketOutcomeAt18:'crash',marketEventTurn:12});assert.equal(strategy.saleAsset(p),2);economy({turn:11,multiplier:1,assets});assert.equal(strategy.saleAsset(p),2);
 economy({turn:11,multiplier:1.5,assets,boxes:{1:{contents:[1,2]}}});assert.equal(strategy.saleAsset(p),null);
});
test('landing history renews only on real turns, survives save copies and resets per boss',()=>{
 const p=actor();let plan=strategy.observe(p,{turn:1,bossId:9,position:1,distance:8});strategy.observe(p,{turn:1,bossId:9,position:1,distance:8});assert.equal(plan.landings.length,1);
 strategy.observe(p,{turn:2,bossId:9,position:2,distance:9});strategy.observe(p,{turn:3,bossId:9,position:1,distance:8});assert.equal(strategy.visits(p,1),2);
 const saved=clone(p);assert.equal(strategy.visits(saved,1),2);plan=strategy.observe(saved,{turn:4,bossId:9,position:2,distance:8});assert.equal(plan.stagnant,1);strategy.observe(saved,{turn:5,bossId:9,position:1,distance:8});assert.equal(saved.cpuPlan.stagnant,2);strategy.observe(saved,{turn:6,bossId:10,position:1,distance:10});assert.equal(saved.cpuPlan.landings.length,1);
});
test('a funded CPU takes boss progress over loops, and never selects an impossible endpoint',()=>{
 const decisions=[{id:'forward',distance:2,score:-24},{id:'loop',distance:5,canBuyAsset:true,visits:0,score:200}];
 assert.equal(rules.choose({kind:'movement',canFight:true,stagnant:0,choices:decisions}).id,'forward');
 const adjacent=[{id:'forward',distance:5,score:0},{id:'fresh',distance:6,canBuyAsset:true,visits:0,score:1}];assert.equal(rules.choose({kind:'movement',canFight:true,stagnant:2,choices:adjacent}).id,'forward');adjacent[1].visits=1;assert.equal(rules.choose({kind:'movement',canFight:true,stagnant:0,choices:adjacent}).id,'forward');
 assert.ok(rules.destination({type:'asset',distance:3,canBuyAsset:false,money:100000,canFight:true})<rules.destination({type:'start',distance:3,money:100000,canFight:true}));
});
function boardFixture(price=60000,owner=null){
 economy();const p=actor(100000),assets={1:{price,owner}},selected=[];let provider;
 const source=fs.readFileSync(require.resolve('../game.js'),'utf8');const segment=source.slice(source.indexOf('const cpuCanChallenge='),source.indexOf('window.CpuController?.attach({'));
 const window={CpuRules:rules,CpuStrategy:strategy,getCurrentTurn:()=>1,OfflineDividends:{snapshot:()=>({})},GameActionInput:{peek:()=>({kind:'dice',phase:'move'})},isSquareMovementInProgress:false};
 const paths=[[{isConnected:true,classList:{contains:()=>true},dataset:{squareId:'2'}},()=>selected.push(2)],[{isConnected:true,classList:{contains:()=>true},dataset:{squareId:'3'}},()=>selected.push(3)]];
 window.CpuController={provider:(name,get)=>provider=get,visible:()=>false};
 const context={window,players:[p],currentPlayer:0,currentTurn:1,localEnding:null,currentBossSquareId:9,currentBossId:1,bossDefeatedCount:0,remainingSteps:3,diceMovementState:{autoMoving:false,history:[]},diceReachableClickHandlers:new Map(paths),mapData:[{id:2,type:'asset',typeIds:[1]},{id:3,type:'start'}],ASSET_BOXES:{1:{contents:[1]}},ASSET_CONTENTS:assets,MAGIC_CONTENTS:{1:{type:'attack'}},calculateMagicCost:()=>1000,marketPrice:x=>x,getShortestDistanceToBoss:id=>id===2?4:id===3?3:6,document:{getElementById:()=>null},rouletteButton:{disabled:false}};
 vm.runInNewContext(segment,context);return {p,assets,context,paths,get:()=>provider(),selected};
}
test('actual board provider and actual shop policy agree on affordability and ownership',()=>{
 for (const [price, owner, money, expected] of [
  [60000, null, 100000, false], [20000, 0, 100000, false],
  [20000, null, 100000, true], [150000, null, 400000, true]
 ]) {
  const fixture = boardFixture(price, owner);
  fixture.p.money = money;
  const decision = fixture.get();
  const asset = decision.choices.find(choice => choice.id === 'move:2');
  assert.equal(asset.canBuyAsset, expected);
  const buy = { id: 'asset:1', category: 'asset', price, purchase: true };
  const close = { id: 'close' };
  const choices = owner == null ? [buy, close] : [close];
  assert.equal(rules.choose({ kind: 'shop', money, openingMoney: money, spent: 0, choices }) === buy, expected);
  rules.choose(decision).run();
  assert.deepEqual(fixture.selected, [3]);
 }
});
test('ownership changing after a real turn invalidates the asset route advantage',()=>{
 const f=boardFixture(20000);assert.equal(f.get().choices[0].canBuyAsset,true);f.assets[1].owner=0;f.p.money-=20000;f.p.assets.push(1);const d=f.get();assert.equal(d.choices[0].canBuyAsset,false);assert.ok(d.choices[0].score<d.choices[1].score);
});
test('foreman policy permits the first loss but avoids repeated blind bets',()=>{
 assert.equal(rules.foremanChoice({penica:110000}),'challenge');assert.equal(rules.foremanChoice({penica:109999}),'decline');assert.equal(rules.foremanChoice({penica:200000,hasLost:true}),'decline');assert.equal(rules.foremanChoice({penica:200000,hasLost:true,memo:true}),'challenge');
});
test('underground chooses a legal full destination toward the visible memo, without undo loops',()=>{
 const mine={position:0,memoTile:4,memo:false};assert.equal(rules.undergroundDestination({remaining:4},mine,ug),4);
 const target=rules.undergroundDestination({remaining:2},mine,ug);assert.ok(ug.reachable(0,null,2).includes(target));assert.notEqual(target,0);
});
test('original underground rules support first loss, memo pickup, rematch and cheating exposure',()=>{
 const human={money:12345,inventory:[1],assets:[],magic:[1]},p=actor();p.underground={position:0,penica:300000,turns:1,memo:false,introduced:true};const initialHuman=clone(human);
 const state={players:[p,human],currentTurn:1,activePlayerIndex:0,undergroundFlow:{playerIndex:0,turnKey:'1:0',step:0,stage:'offer',page:0}};
 const context={totalAssets:player=>player.money};let earned=0;
 function act(action='next'){const f=state.undergroundFlow;assert.equal(ug.act(state,{turnKey:f.turnKey,step:f.step,stage:f.stage,action},context,()=>0),true);}
 act(rules.foremanChoice(p.underground));for(let i=0;i<20&&state.undergroundFlow.stage!=='offer';i++)act();assert.equal(p.underground.hasLost,true);assert.equal(p.underground.penica,250000);act(rules.foremanChoice(p.underground));act();assert.equal(p.underground.memoTile,undefined);
 state.currentTurn=2;p.underground.turns++;state.undergroundFlow={playerIndex:0,turnKey:'2:0',step:0,stage:'offer',page:0};act('decline');act();assert.equal(p.underground.memoTile,2);
 state.currentTurn=3;state.undergroundFlow={playerIndex:0,turnKey:'3:0',step:0,stage:'choose',page:0,remaining:2,move:2,moveHistory:[0]};act('destination:'+rules.undergroundDestination(state.undergroundFlow,p.underground,ug));while(state.undergroundFlow.stage==='moving')act();assert.equal(p.underground.position,2);act();earned=state.undergroundFlow.amount;act();act();
 if(state.undergroundFlow.stage==='offer'){act('decline');act();}while(state.undergroundFlow.stage==='memo')act();assert.equal(p.underground.memo,true);
 state.currentTurn=4;state.undergroundFlow={playerIndex:0,turnKey:'4:0',step:0,stage:'offer',page:0};act(rules.foremanChoice(p.underground));for(let i=0;i<40&&state.undergroundFlow.stage!=='won';i++)act();assert.equal(state.undergroundFlow.stage,'won');assert.equal(p.underground.penica,200000+earned+state.undergroundFlow.amount);assert.deepEqual(human,initialHuman);act();assert.equal(state.undergroundFlow.stage,'release');
});


test('actual ready-board provider requests an eligible book once, before rolling',()=>{
 const f=boardFixture(),c=f.context;f.paths.length=0;c.diceReachableClickHandlers.clear();f.p.money=300000;
 c.window.GameActionInput.peek=()=>null;c.hasNextDiceAllSix=()=>false;c.GuidebookRules=books;
 const state={players:[f.p,actor()],activePlayerIndex:0,currentTurn:10,guidebook:{ownerIndex:1,remaining:[3,3],requestRemaining:[2,2],offers:[],view:null}};
 c.guidebookState=()=>state;c.guidebookRequestButton={visible:true,disabled:false,onclick:()=>f.selected.push('book')};c.window.CpuController.visible=node=>Boolean(node?.visible);c.rollCurrentPlayerDice=()=>f.selected.push('roll');
 const next=f.get();assert.equal(next.choices[0].id,'request-book');next.choices[0].run();assert.deepEqual(f.selected,['book']);state.guidebook.offers.push({buyer:0,prepaid:true,amount:30000});const after=f.get();assert.equal(after.choices[0].id,'roll');
});
test('local save and restore retain CPU knowledge and route memory without changing human data',async()=>{
 const {controller,copy}=require('../local-match-save');let record=null;
 const save=controller({store:{read:async()=>copy(record),write:async value=>{record=copy(value);return true;}}});
 const p={...actor(100000),name:'cpu',characterId:1,magicPower:1000};strategy.learnBook(p,30,{marketOutcomeAt18:'boom',marketEventTurn:12});strategy.observe(p,{turn:10,bossId:'1:0:9',position:1,distance:5});
 const human={name:'human',magicPower:1000,characterId:2,controlType:'human',money:100000,position:1,inventory:[],assets:[],magic:[1]};const before=clone(human);
 await save.start({players:[p,human],maxTurns:30,currentTurn:10,currentPlayer:0,remainingSteps:0,boss:{id:1,hp:1000,squareId:9,defeatedCount:0},assetOwners:{},dividends:{},world:{},flows:{}});const restored=await save.read();
 assert.deepEqual(restored.state.players[0].cpuKnowledge,p.cpuKnowledge);assert.deepEqual(restored.state.players[0].cpuPlan,p.cpuPlan);assert.deepEqual(restored.state.players[1],before);
});
