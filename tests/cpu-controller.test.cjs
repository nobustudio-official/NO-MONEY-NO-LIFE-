const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const rules=require('../cpu-rules');
function fixture(){
 const window={},module={exports:{}};vm.runInNewContext(fs.readFileSync(require.resolve('../cpu-controller'),'utf8'),{window,module,console,setInterval,clearInterval});
 const api=module.exports,players=[{controlType:'human'},{controlType:'cpu'}];let time=0,stamp='1:1',blocked=false,online=false;
 const driver=api.create({players:()=>players,stamp:()=>stamp,blocked:()=>blocked,online:()=>online},{rules,now:()=>time,delay:100});
 const element=()=>({isConnected:true,hidden:false,style:{display:'block'},getClientRects:()=>[{}]});
 return {api,players,driver,element,setTime:t=>time=t,stamp:s=>stamp=s,block:b=>blocked=b,online:b=>online=b};
}
const flush=()=>new Promise(r=>setImmediate(r));
async function act(f){f.driver.tick();f.setTime(101);f.driver.tick();await flush();}
test('human turns, online matches and global transitions never auto-act',async()=>{
 for(const mode of ['human','online','blocked']){const f=fixture();let n=0;f.api.provider('test',()=>({owner:mode==='human'?0:1,choices:[{id:'go',run:()=>n++}]}));if(mode==='online')f.online(true);if(mode==='blocked')f.block(true);await act(f);assert.equal(n,0);}
});
test('a paced CPU action runs once even when its view remains visible',async()=>{
 const f=fixture();let n=0;f.api.provider('test',()=>({owner:1,choices:[{id:'go',run:()=>n++}]}));f.driver.tick();assert.equal(n,0);await act(f);f.setTime(2000);f.driver.tick();await flush();assert.equal(n,1);
});
test('closing a queued view cancels its stale callback',async()=>{
 const f=fixture(),root=f.element();let n=0;f.api.bind(root,1,()=>({choices:[{id:'go',run:()=>n++}]}));f.driver.tick();root.hidden=true;f.setTime(200);f.driver.tick();await flush();assert.equal(n,0);
});
test('changing the turn or decision owner cancels the queued choice',async()=>{
 const f=fixture();let n=0,owner=1;f.api.provider('test',()=>({owner,choices:[{id:'go',run:()=>n++}]}));f.driver.tick();owner=0;f.stamp('2:0');f.setTime(200);f.driver.tick();await flush();assert.equal(n,0);
});
test('CPU can collect its own reward during a human turn, never the human reward',async()=>{
 const f=fixture();let human=0,cpu=0;f.api.bind(f.element(),1,()=>({owner:1,key:'own-claim',choices:[{id:'claim',run:()=>cpu++}]}));await act(f);assert.equal(cpu,1);assert.equal(human,0);
});
test('a busy or manual top surface blocks the ready board beneath it',async()=>{
 for(const manual of [true,false]){const f=fixture();let n=0;f.api.provider('board',()=>({owner:1,choices:[{id:'roll',run:()=>n++}]}),0);f.api.bind(f.element(),1,()=>({manual,choices:[]}),{priority:100});await act(f);assert.equal(n,0);}
});
test('in-flight async actions cannot be repeated or overtaken',async()=>{
 const f=fixture();let n=0,complete;f.api.provider('test',()=>({owner:1,choices:[{id:'go',run:()=>{n++;return new Promise(r=>complete=r);}}]}));f.driver.tick();f.setTime(101);f.driver.tick();await flush();f.setTime(400);f.driver.tick();assert.equal(n,1);complete();await flush();f.driver.tick();assert.equal(n,1);
});
test('disposing a session cancels a callback queued in the microtask',async()=>{
 const f=fixture();let n=0;f.api.provider('test',()=>({owner:1,choices:[{id:'go',run:()=>n++}]}));f.driver.tick();f.setTime(101);f.driver.tick();f.driver.dispose();await flush();assert.equal(n,0);
});
test('old saves are human by default; only explicit CPU metadata enables it',()=>{
 assert.equal(rules.isCpu({}),false);assert.equal(rules.isCpu({controlType:'human'}),false);assert.equal(rules.isCpu({controlType:'cpu'}),true);
});
test('shop spending preserves cash and avoids ineffective or duplicate buys',()=>{
 const close={id:'close'},buy={id:'buy',purchase:true,price:30000};
 assert.equal(rules.choose({kind:'shop',money:100000,openingMoney:100000,spent:0,choices:[buy,close]}),buy);
 assert.equal(rules.choose({kind:'shop',money:35000,openingMoney:100000,spent:0,choices:[buy,close]}),close);
 assert.equal(rules.choose({kind:'shop',money:100000,openingMoney:100000,spent:20000,choices:[buy,close]}),close);
 assert.equal(rules.choose({kind:'shop',money:100000,openingMoney:100000,spent:0,choices:[{...buy,useful:false},close]}),close);
});
test('battle policy chooses affordable finishing damage, with cheaper ties',()=>{
 const a={id:'magic:1',cost:1000,damage:1000},b={id:'magic:2',cost:2000,damage:2000},c={id:'magic:3',cost:3000,damage:5000},escape={id:'escape'};
 assert.equal(rules.choose({kind:'battle',money:2500,hp:1800,choices:[a,b,c,escape]}),b);
 assert.equal(rules.choose({kind:'battle',money:5000,hp:500,choices:[a,b,c,escape]}),a);
 assert.equal(rules.choose({kind:'battle',money:0,hp:500,choices:[a,b,c,escape]}),escape);
});
test('movement chooses among offered legal endpoints only',()=>{
 const options=[{id:'move:3',score:-30},{id:'move:9',score:10}];assert.equal(rules.choose({kind:'movement',choices:options}),options[1]);assert.equal(rules.choose({choices:[]}),null);
});

test('CPU asset detours end after ownership changes; boss approach wins over empty shops',()=>{
 const approach=rules.destination({type:'start',distance:1,money:100000,magicPower:1000});
 const empty=rules.destination({type:'asset',distance:5,money:100000,magicPower:1000,canBuyAsset:false});
 assert.ok(approach>empty);
 const boss=rules.destination({type:'monster',distance:0,money:100000,magicPower:1000,isBoss:true});assert.ok(boss>approach);
});
test('local save keeps mixed controller identities and rejects invalid metadata',async()=>{
 const {controller,copy,validate}=require('../local-match-save');let record=null;
 const save=controller({store:{read:async()=>copy(record),write:async value=>{record=copy(value);return true;}}});
 const state={players:[{name:'human',controlType:'human',characterId:1,money:100000,magicPower:1000,position:139,inventory:[1],assets:[],magic:[1]},{name:'cpu',controlType:'cpu',characterId:2,money:100000,magicPower:1000,position:139,inventory:[1],assets:[],magic:[1]}],maxTurns:30,currentTurn:1,currentPlayer:0,remainingSteps:0,boss:{id:1,hp:1000,squareId:244,defeatedCount:0},assetOwners:{},dividends:{},world:{},flows:{}};
 await save.start(state);const restored=await save.read();assert.deepEqual(restored.state.players.map(p=>p.controlType),['human','cpu']);const bad=copy(restored);bad.state.players[1].controlType='auto';assert.throws(()=>validate(bad));
});

test('boss approach and challenge share the same public casting-cost threshold',()=>{
 assert.equal(rules.canChallenge(100000,[]),false);assert.equal(rules.canChallenge(25000,[10000]),false);assert.equal(rules.canChallenge(30000,[10000,15000]),true);
 assert.ok(rules.destination({isBoss:true,canFight:false,distance:0,money:100000})<rules.destination({isBoss:true,canFight:true,distance:0,money:100000}));
});

test('a modal opened before execution cancels the action and permits a later retry',async()=>{
 const f=fixture();let n=0;f.api.provider('test',()=>({owner:1,choices:[{id:'go',run:()=>n++}]}));f.driver.tick();f.setTime(101);f.driver.tick();f.block(true);await flush();assert.equal(n,0);f.block(false);f.setTime(200);f.driver.tick();f.setTime(301);f.driver.tick();await flush();assert.equal(n,1);
});
test('a queued turn change cannot execute an old player command',async()=>{
 const f=fixture();let n=0;f.api.provider('test',()=>({owner:1,choices:[{id:'go',run:()=>n++}]}));f.driver.tick();f.setTime(101);f.driver.tick();f.stamp('2:0');await flush();assert.equal(n,0);
});
