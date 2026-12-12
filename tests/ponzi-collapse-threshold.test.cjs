const {test}=require('node:test');
const assert=require('node:assert/strict');
const rules=require('../ponzi-rules');
const economy=require('../economy');
const {controller,copy}=require('../local-match-save');

function appearance(count=4){
 return {currentTurn:20,activePlayerIndex:0,marketKind:'boom',marketPreviousKind:'normal',marketStartedTurn:19,
  players:Array.from({length:count},(_,i)=>({name:'P'+i,characterId:i+1,money:500000,magicPower:1000,position:1,assets:[],inventory:[],magic:[]}))};
}
const assetValue=p=>p.money+500000;
const create=(random=()=>.5,count=4)=>{const s=appearance(count);rules.prepare(s,assetValue,random);return s};
const unexpected=()=>{throw Error('unexpected redraw or asset recalculation')};

for(const count of [1,2,4,6])test(`${count} players: threshold is drawn once inside 25-35% in 10,000G units`,()=>{
 for(const roll of [0,.23,.5,.77,1-Number.EPSILON]){
  let draws=0;const s=create(()=>{draws++;return roll},count),p=s.ponzi,total=count*1000000;
  assert.equal(draws,1);assert.equal(p.appearanceTotalAssets,total);assert.equal(p.collapseThreshold%10000,0);
  assert.ok(p.collapseThreshold>=total*.25&&p.collapseThreshold<=total*.35);
  const lo=Math.ceil(total*.25/10000),hi=Math.floor(total*.35/10000);
  assert.equal(p.collapseThreshold,(lo+Math.floor(roll*(hi-lo+1)))*10000);
  rules.prepare(s,unexpected,unexpected);assert.equal(draws,1);
 }
});

test('rounding stays inside the ratio bounds for an appearance total not divisible by 10,000G',()=>{
 for(const roll of [0,.5,1-Number.EPSILON]){
  const s=appearance(2);rules.prepare(s,()=>500001,()=>roll);
  assert.equal(s.ponzi.appearanceTotalAssets,1000002);
  assert.ok(s.ponzi.collapseThreshold>=250000.5&&s.ponzi.collapseThreshold<=350000.7);
  assert.equal(s.ponzi.collapseThreshold%10000,0);
 }
});

test('snapshot includes actual holdings at the appearance market price, without changing gold or ownership',()=>{
 const s=appearance(2),assets={1:{price:600000,yield:10},2:{price:1000000,yield:10}};
 s.players[0].money=100000;s.players[0].assets=[1];s.players[1].money=200000;s.players[1].assets=[2];
 s.marketExponent=Math.log2(1.5);const before=JSON.stringify(s.players),prices=JSON.stringify(assets);
 const total=p=>economy.calculateTotalAssetValue(p,assets,s.marketExponent);
 const expected=s.players.reduce((sum,p)=>sum+total(p),0);rules.prepare(s,total,()=>.5);
 assert.equal(s.ponzi.appearanceTotalAssets,expected);assert.equal(expected,2700000);
 assert.equal(JSON.stringify(s.players),before);assert.equal(JSON.stringify(assets),prices);
});

test('appearance gates do not draw a threshold until the existing conditions are satisfied',()=>{
 for(const change of [s=>s.currentTurn=19,s=>s.currentTurn=21,s=>s.activePlayerIndex=1,s=>s.marketPreviousKind='crash',s=>s.marketKind='normal']){
  const s=appearance();change(s);rules.prepare(s,assetValue,unexpected);assert.equal(s.ponzi,undefined);
 }
 const poor=appearance();poor.players[0].money=0;rules.prepare(poor,assetValue,unexpected);assert.equal(poor.ponzi,undefined);
});

for(const delta of [-10000,0,10000])test(`real investment flow: ${delta<0?'below':delta>0?'above':'exactly at'} the fixed threshold at the scheduled visit`,()=>{
 const s=create();assert.equal(s.ponzi.collapseThreshold,1200000);
 for(let i=0;i<4;i++){
  s.activePlayerIndex=i;assert.equal(rules.act(s,'invest',300000+(i===0?delta:0)),null);
  assert.equal(rules.act(s,'acknowledge'),null);
 }
 const p=s.ponzi,balances=s.players.map(p=>p.money);assert.equal(p.phase,'waiting');
 s.currentTurn=p.nextPayoutTurn-1;s.activePlayerIndex=0;rules.prepare(s,unexpected,unexpected);assert.equal(p.phase,'waiting');
 s.currentTurn++;s.activePlayerIndex=1;rules.prepare(s,unexpected,unexpected);assert.equal(p.phase,'waiting');
 s.activePlayerIndex=0;rules.prepare(s,unexpected,unexpected);
 assert.equal(p.payout.failed,delta>=0);assert.deepEqual(s.players.map(p=>p.money),balances);
 assert.equal(rules.act(s,'receive'),null);const paid=s.players.map(p=>p.money);
 assert.deepEqual(paid,balances.map((balance,i)=>balance+(delta>=0?0:Math.floor(p.investments[i]*.3))));
 assert.equal(rules.act(s,'receive'),null);assert.deepEqual(s.players.map(p=>p.money),paid);
 assert.equal(rules.act(s,'continue'),null);assert.equal(p.phase,delta>=0?'ending':'choices');
 assert.equal(p.collapseThreshold,1200000);assert.equal(p.appearanceTotalAssets,4000000);
});

test('asset changes, market changes, payouts and JSON recovery never redraw the appearance threshold',()=>{
 let s=create(),p=s.ponzi;const threshold=p.collapseThreshold,total=p.appearanceTotalAssets;
 for(let i=0;i<4;i++){s.activePlayerIndex=i;assert.equal(rules.act(s,'invest',10000),null);assert.equal(rules.act(s,'acknowledge'),null)}
 s=copy(s);s.currentTurn=s.ponzi.nextPayoutTurn;s.activePlayerIndex=0;s.marketKind='crash';s.players[0].money+=9000000;
 rules.prepare(s,unexpected,unexpected);assert.equal(s.ponzi.payout.failed,false);
 assert.equal(rules.act(s,'receive'),null);assert.equal(rules.act(s,'continue'),null);
 rules.prepare(s,unexpected,unexpected);assert.equal(s.ponzi.collapseThreshold,threshold);assert.equal(s.ponzi.appearanceTotalAssets,total);
});

test('the actual local save controller preserves the threshold across a fresh controller and resume',async()=>{
 const s=create(),threshold=s.ponzi.collapseThreshold;let stored=null;
 const store={read:async()=>copy(stored),write:async value=>{stored=copy(value);return true}};
 const state={players:s.players,maxTurns:30,currentTurn:20,currentPlayer:0,remainingSteps:0,
  boss:{id:2,hp:800,squareId:1,defeatedCount:1},assetOwners:{},dividends:{},world:{},flows:{ponzi:s.ponzi}};
 const save=controller({store,id:()=> 'ponzi-fixed-threshold'});await save.start(state,{phase:'ponzi'});
 assert.equal(await save.checkpoint(state,{phase:'ponzi'}),true);
 state.flows.ponzi.collapseThreshold=1;
 const record=await controller({store}).read();assert.equal(record.state.flows.ponzi.collapseThreshold,threshold);
 const resumed={...s,players:record.state.players,ponzi:record.state.flows.ponzi};
 rules.prepare(resumed,unexpected,unexpected);assert.equal(resumed.ponzi.collapseThreshold,threshold);assert.equal(resumed.ponzi.appearanceTotalAssets,4000000);
});

test('zero-principal departure, everyone declining, and the fixed 30% payout retain their existing behavior',()=>{
 assert.equal(rules.config.payoutRate,.3);assert.equal(rules.config.payoutInterval,3);
 for(const empty of [false,true]){
  const s=create();s.ponzi.phase='waiting';s.ponzi.nextPayoutTurn=s.currentTurn;s.ponzi.declinedThisRound.fill(true);
  if(!empty)s.ponzi.investments[0]=10000;
  rules.prepare(s,unexpected,unexpected);
  if(empty)assert.equal(s.ponzi.phase,'departed');else assert.equal(s.ponzi.payout.failed,true);
 }
});

test('ongoing legacy saves without an appearance snapshot retain their original threshold and never draw again',()=>{
 for(const extra of [0,10000]){
  const s=appearance(2);s.ponzi={phase:'waiting',round:1,nextIndex:0,nextPayoutTurn:20,investments:[200000+extra,200000],declinedThisRound:[false,false]};
  rules.prepare(s,unexpected,unexpected);assert.equal(s.ponzi.payout.failed,extra>0);
  assert.equal(s.ponzi.collapseThreshold,undefined);assert.equal(s.ponzi.appearanceTotalAssets,undefined);
 }
});
