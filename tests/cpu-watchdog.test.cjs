const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const rules=require('../cpu-rules');
const flush=()=>new Promise(r=>setImmediate(r));
function fixture(schedule=setTimeout){
 const window={},module={exports:{}};vm.runInNewContext(fs.readFileSync(require.resolve('../cpu-controller'),'utf8'),{window,module,console,setInterval,clearInterval,setTimeout:schedule,clearTimeout});
 const api=module.exports,players=[{controlType:'human'},{controlType:'cpu'}];let time=0,stamp='1:1',actor=1,manual=false,blocked=false,hidden=false,progress='',decision={owner:1,key:'ready',choices:[]};const notices=[];
 const context={players:()=>players,activeIndex:()=>actor,stamp:()=>stamp,manual:()=>manual,blocked:()=>blocked,suspended:()=>hidden,progress:()=>progress};
 api.provider('fixture',()=>decision,100);
 const driver=api.create(context,{rules,now:()=>time,delay:10,timeout:100,onPause:info=>notices.push(info)});
 return {api,window,context,driver,notices,setTime:v=>time=v,setActor:v=>actor=v,setStamp:v=>stamp=v,setManual:v=>manual=v,setBlocked:v=>blocked=v,setHidden:v=>hidden=v,setProgress:v=>progress=v,setDecision:v=>decision=v};
}
async function execute(f){f.driver.tick();f.setTime(11);f.driver.tick();await flush();}
test('CPU input is locked during thinking and the lock changes before the next poll',()=>{
 const f=fixture();assert.equal(f.driver.shouldLock(),true);f.setActor(0);f.setStamp('1:0');assert.equal(f.driver.shouldLock(),false);f.setActor(1);f.setStamp('2:1');assert.equal(f.driver.shouldLock(),true);
});
test('known human decisions and global manual displays unlock immediately',()=>{
 const f=fixture();f.setDecision({owner:0,key:'human-receipt',choices:[]});assert.equal(f.driver.shouldLock(),false);f.setDecision({owner:1,key:'result',manual:true,choices:[]});assert.equal(f.driver.shouldLock(),false);f.setManual(true);f.setBlocked(true);assert.equal(f.driver.shouldLock(),false);
});
test('a CPU waiting for movement or a handoff does not become an accidental human turn',()=>{
 const f=fixture();f.setDecision({choices:[]});f.driver.tick();assert.equal(f.driver.shouldLock(),true);f.setBlocked(true);assert.equal(f.driver.shouldLock(),true);f.setTime(101);f.driver.tick();f.setTime(202);f.driver.tick();assert.equal(f.driver.shouldLock(),false);
});
test('no legal CPU choice unlocks after a bounded wait and stays manual for the turn',()=>{
 const f=fixture();f.driver.tick();f.setTime(99);f.driver.tick();assert.equal(f.driver.shouldLock(),true);f.setTime(101);f.driver.tick();assert.equal(f.driver.shouldLock(),false);assert.equal(f.driver.state().reason,'no-progress');let n=0;f.setDecision({owner:1,key:'recovered',choices:[{id:'go',run:()=>n++}]});f.setTime(200);f.driver.tick();assert.equal(n,0);assert.equal(f.driver.shouldLock(),false);assert.equal(f.notices.length,1);
});
test('unknown waiting surfaces also have a timeout',()=>{
 const f=fixture();f.setDecision(null);f.driver.tick();assert.equal(f.driver.shouldLock(),true);f.setTime(101);f.driver.tick();assert.equal(f.driver.state().paused,true);assert.equal(f.driver.shouldLock(),false);
});
test('normal logical progress renews the bounded waiting period',()=>{
 const f=fixture();f.driver.tick();for(let i=1;i<8;i++){f.setTime(i*90);f.setProgress('position:'+i);f.driver.tick();assert.equal(f.driver.state().paused,false);}f.setTime(731);f.driver.tick();assert.equal(f.driver.shouldLock(),false);
});
test('battle and dialogue waits permit long normal effects, with an upper bound',()=>{
 for(const [kind,limit]of [['battle',30000],['boss-opening',30000],['maou-dialogue',60000]]){const f=fixture();f.setDecision({owner:1,kind,key:'effect',choices:[]});f.driver.tick();f.setTime(limit-1);f.driver.tick();assert.equal(f.driver.state().paused,false);f.setTime(limit+1);f.driver.tick();assert.equal(f.driver.shouldLock(),false);}
});
test('a rejected action releases input immediately and cancels later automatic actions',async()=>{
 const f=fixture();let n=0;f.setDecision({owner:1,key:'throw',choices:[{id:'buy',run:()=>{n++;throw Error('injected failure');}}]});await execute(f);assert.equal(f.driver.state().reason,'action-error');assert.equal(f.driver.shouldLock(),false);f.setTime(900);f.driver.tick();await flush();assert.equal(n,1);
});
test('a never-settling action is monitored and late settlement cannot restart the CPU',async()=>{
 const f=fixture();let resolve,n=0;f.setDecision({owner:1,key:'save',choices:[{id:'claim',run:()=>{n++;return new Promise(r=>resolve=r);}}]});await execute(f);assert.equal(f.driver.state().running,true);f.setTime(101);f.driver.tick();assert.equal(f.driver.state().reason,'action-timeout');assert.equal(f.driver.shouldLock(),false);resolve();await flush();f.setTime(300);f.driver.tick();await flush();assert.equal(n,1);assert.equal(f.driver.state().paused,true);
});
test('changing decision ownership cancels a queued command before execution',async()=>{
 const f=fixture();let n=0;f.setDecision({owner:1,key:'cpu',choices:[{id:'go',run:()=>n++}]});f.driver.tick();f.setTime(11);f.driver.tick();f.setDecision({owner:0,key:'human',choices:[{id:'go',run:()=>n++}]});await flush();assert.equal(n,0);assert.equal(f.driver.shouldLock(),false);
});
test('next CPU turn resumes automatically without an old Promise taking over the new operation',async()=>{
 const f=fixture();let oldResolve,newResolve,n=0;f.setDecision({owner:1,key:'old',choices:[{id:'go',run:()=>new Promise(r=>oldResolve=r)}]});await execute(f);f.setTime(101);f.driver.tick();f.setStamp('2:1');f.setDecision({owner:1,key:'new',choices:[{id:'go',run:()=>{n++;return new Promise(r=>newResolve=r);}}]});f.driver.tick();f.setTime(112);f.driver.tick();await flush();assert.equal(n,1);assert.equal(f.driver.shouldLock(),true);oldResolve();await flush();assert.equal(f.driver.state().running,true);newResolve();await flush();assert.equal(f.driver.state().running,false);
});
test('backgrounding does not trigger a false timeout on return',()=>{
 const f=fixture();f.driver.tick();f.setTime(80);f.setHidden(true);f.driver.tick();assert.equal(f.driver.shouldLock(),false);f.setTime(10000);f.setHidden(false);f.driver.tick();assert.equal(f.driver.state().paused,false);assert.equal(f.driver.shouldLock(),true);
});
test('provider and policy failures release the guard, including errors during input checks',()=>{
 const f=fixture();f.api.provider('broken',()=>{throw Error('bad view');},200);assert.equal(f.driver.shouldLock(),false);assert.equal(f.driver.state().paused,true);assert.equal(f.notices.length,1);
});
test('disposing always unlocks even if an operation never completes',async()=>{
 const f=fixture();f.setDecision({owner:1,key:'hang',choices:[{id:'go',run:()=>new Promise(()=>{})}]});await execute(f);f.driver.dispose();assert.equal(f.driver.shouldLock(),false);
});
test('checkpoint recovery reads only committed state and records a manual resume before reload',async()=>{
 const f=fixture();f.driver.pause('timeout');let stored,reloaded=0;const saved={status:'unfinished',gameId:'match',state:{currentTurn:1,currentPlayer:1}};
 f.window.LocalMatchSave={validate:s=>assert.equal(s,saved),indexedDBStore:()=>({read:async()=>saved})};f.window.location={reload:()=>reloaded++};f.context.matchId=()=> 'match';
 await f.api.recover(f.context,f.driver,{setItem:(key,value)=>stored=JSON.parse(value)});assert.deepEqual(stored,{gameId:'match',stamp:'1:1'});assert.equal(reloaded,1);
});
test('a checkpoint request cannot reload after the player manually ends the turn',async()=>{
 const f=fixture();f.driver.pause('timeout');let complete,reloaded=0;const saved={status:'unfinished',gameId:'match',state:{currentTurn:1,currentPlayer:1}};
 f.window.LocalMatchSave={validate(){},indexedDBStore:()=>({read:()=>new Promise(r=>complete=r)})};f.window.location={reload:()=>reloaded++};f.context.matchId=()=> 'match';const result=f.api.recover(f.context,f.driver,{setItem(){throw Error('must not write');}});f.setStamp('2:0');complete(saved);await assert.rejects(result,/手番が変わった/);assert.equal(reloaded,0);
});
test('another match or a failed save read cannot reset or relock the current turn',async()=>{
 for(const invalid of [false,true]){const f=fixture();f.driver.pause('timeout');let reload=0;f.context.matchId=()=> 'current';f.window.location={reload:()=>reload++};f.window.LocalMatchSave={validate(){},indexedDBStore:()=>({read:async()=>{if(invalid)throw Error('storage unavailable');return {status:'unfinished',gameId:'other',state:{}};}})};await assert.rejects(f.api.recover(f.context,f.driver,{setItem(){}}));assert.equal(reload,0);assert.equal(f.driver.shouldLock(),false);}
});

test('an unresponsive checkpoint read is bounded and leaves manual input available',async()=>{
 const f=fixture(callback=>{queueMicrotask(callback);return 0;});f.driver.pause('timeout');let reload=0;
 f.window.LocalMatchSave={validate(){},indexedDBStore:()=>({read:()=>new Promise(()=>{})})};f.window.location={reload:()=>reload++};f.context.matchId=()=> 'current';await assert.rejects(f.api.recover(f.context,f.driver,{setItem(){}}),/保存データを確認できません/);assert.equal(reload,0);assert.equal(f.driver.shouldLock(),false);
});
test('a recovery display failure cannot retain a CPU lock',()=>{
 const f=fixture();const run=f.api.create(f.context,{rules,now:()=>0,onPause(){throw Error('display failure');}});run.pause('fault');assert.equal(run.shouldLock(),false);
});

test('repainting an identical scene cannot keep a stalled CPU locked forever',()=>{
 const f=fixture(),node={isConnected:true,style:{display:'block'},getClientRects:()=>[{}]},decision={kind:'wait',key:'same',choices:[]};
 f.api.bind(node,1,()=>decision,{priority:200});f.driver.tick();for(let i=1;i<=6;i++){f.setTime(i*20);f.api.bind(node,1,()=>decision,{priority:200});f.driver.tick();}assert.equal(f.driver.shouldLock(),false);assert.equal(f.driver.state().paused,true);
});
test('checkpoint reload restores manual control for that CPU turn, then clears it on the next turn',()=>{
 const events=[],data=new Map([['nmnl-cpu-manual-resume',JSON.stringify({gameId:'saved-match',stamp:'1:1'})]]);let stamp='1:1',actor=1,probe,cleared=0;
 const window={CpuRules:rules,sessionStorage:{getItem:key=>data.get(key)||null,setItem:(k,v)=>data.set(k,v),removeItem:key=>data.delete(key)},CpuInput:{attach:options=>{probe=options.locked;return {refresh(){},notice(){},clear(){cleared++;},dispose(){}};}},document:{addEventListener:(...v)=>events.push(v),removeEventListener(){} }},module={exports:{}};
 vm.runInNewContext(fs.readFileSync(require.resolve('../cpu-controller'),'utf8'),{window,module,console,setInterval:()=>0,clearInterval(){},setTimeout,clearTimeout});
 const api=module.exports,players=[{controlType:'human'},{controlType:'cpu'}];api.provider('test',()=>({owner:actor,key:'test',choices:[]}),1);
 api.attach({players:()=>players,activeIndex:()=>actor,stamp:()=>stamp,matchId:()=> 'saved-match',manual:()=>false,blocked:()=>false});assert.equal(probe(),false);assert.equal(api.inspect().paused,true);
 stamp='2:1';assert.equal(probe(),true);assert.equal(api.inspect()?.paused??false,false);assert.equal(data.has('nmnl-cpu-manual-resume'),false);assert.ok(cleared>0);api.detach();assert.equal(api.blocksInput(),false);
});
