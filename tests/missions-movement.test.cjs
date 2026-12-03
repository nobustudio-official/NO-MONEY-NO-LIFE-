const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');

test('movement input guard admits mission controls only; all existing movement guards remain when module is removed',()=>{
 for(const enabled of [false,true]){
  const listeners={},mission={},other={},arrow={};
  for(const el of [mission,other,arrow])el.closest=selector=>selector.includes('.dice-movement-arrow')&&el===arrow?el:selector.includes('button, input, select, textarea')?el:null;
  const window={Missions:enabled?{allowsInput:target=>target===mission}:undefined,dispatchEvent(){}};
  const document={addEventListener(name,fn){listeners[name]=fn},querySelectorAll:()=>[],querySelector:()=>null};
  vm.runInNewContext(fs.readFileSync(require.resolve('../game-action-input'),'utf8'),{window,document,Event});
  const action=window.GameActionInput.begin('dice','1:0','move');
  const blocked=target=>{let stopped=false;listeners.click({target,preventDefault(){stopped=true},stopImmediatePropagation(){}});return stopped};
  assert.equal(blocked(mission),!enabled);assert.equal(blocked(other),true);assert.equal(blocked(arrow),false);assert.equal(action.isCurrent(),true);
 }
});

test('the real one-step continuation waits for the mission gate, and stays unchanged without the module',async()=>{
 const source=fs.readFileSync(require.resolve('../game'),'utf8');
 const start=source.indexOf('function moveOneStep('),end=source.indexOf('function getReachableStopSquares(',start);
 const step=source.slice(start,end);
 for(const enabled of [false,true]){
  let release,continued=false;
  const gate=new Promise(resolve=>release=resolve),player={position:1};
  const context={currentTurn:1,currentPlayer:0,players:[player],mapData:[{id:1,x:0,y:0},{id:2,x:1,y:0}],diceMovementState:{active:true},renderMap:()=>Promise.resolve(),renderPlayers(){},refreshShortestPathToBoss(){},window:{Missions:enabled?{waitForMovement:subject=>{assert.equal(subject,player);return gate}}:undefined,GameSE:{play:()=>Promise.resolve()}},console};
  vm.createContext(context);vm.runInContext(step,context);
  const pending=context.moveOneStep(player,2).then(()=>continued=true);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(player.position,2);assert.equal(continued,!enabled);
  release();await pending;assert.equal(continued,true);
 }
});
