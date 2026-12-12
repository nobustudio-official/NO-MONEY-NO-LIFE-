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


// Run the production visibility predicates and destination-click route in isolation.
function missionMovementRuntime(item = false) {
 const game=fs.readFileSync(require.resolve('../game'),'utf8'),missions=fs.readFileSync(require.resolve('../missions'),'utf8');
 const extract=(source,name)=>{
  const start=source.indexOf('function '+name+'(');assert.ok(start>=0,name);
  let end=source.indexOf('{',start)+1,depth=1;
  for(;depth;end++){assert.ok(end<source.length,name+' closing brace');if(source[end]==='{')depth++;if(source[end]==='}')depth--;}
  return source.slice(start,end);
 };
 const rules=require('../mission-rules'),players=[0,1].map(i=>({name:'P'+i,position:1,money:100000,inventory:[],assets:[],magic:[]}));players.forEach(rules.unlock);
 const frames=[],animations=[],arrivals=[],checkpoints=[],entry={hidden:true,setAttribute(){}},countBadge={};
 const handlers=new Set(),node={classList:{add(){}},addEventListener(type,fn){handlers.add(fn)},removeEventListener(type,fn){handlers.delete(fn)}};
 const action={kind:item?'item-use':'dice',phase:item?'waiting':'move',isCurrent:()=>true,setPhase(phase){this.phase=phase}};
 const visible={hidden:false,style:{display:'block'},isConnected:true,inert:false,closest:()=>null,getClientRects:()=>[{}]};
 const ctx={console,players,currentPlayer:0,currentTurn:1,bossDefeatedCount:1,remainingSteps:3,
  diceMovementState:{active:true,isItemMovement:item,player:players[0],startPosition:1,history:[1],autoMoving:false,totalSteps:3},
  rouletteButton:{disabled:true,getAttribute:()=>null},inventoryButton:{disabled:true},localEnding:false,
  activeHatatakiFlow:null,localMugging:null,offlineFukubukuroEvent:null,offlinePonzi:null,offlineUndergroundFlow:null,offlineImmunityExpiry:null,offlineGuidebook:null,offlineSpecialReward:null,
  localSave:{checkpoint:phase=>checkpoints.push(phase)},getOfflineUndergroundState(){},
  updatePlayerStatusUI(){},renderPlayers(){},refreshShortestPathToBoss(){},
  closeOnlineDiceMovementView(){},clearDiceMovementArrows(){},clearReachableHighlights(){},hideDiceMovementReturnButton(){},hideDiceMovementCounter(){},hideSquareDetail(){},
  diceReachableClickHandlers:new Map(),getReachableStopSquares:()=>new Map([[4,[1,2,3,4]]]),
  mapData:[1,2,3,4].map(id=>({id,x:id,y:0})),
  document:{getElementById:id=>id==='choiceArea'?{replaceChildren(){}}:null,querySelector:selector=>selector.includes('.map-node')?node:null,querySelectorAll:()=>[]},
  window:{gameOpeningComplete:true,isSquareMovementInProgress:false,SpecialRewardRules:{pending:()=>false},GameActionInput:{get:kind=>kind===action.kind?action:null},GameSE:{play:()=>Promise.resolve()},Missions:{attach(context){ctx.context=context},waitForMovement(){}}},
  disposed:false,offline:()=>true,screen:visible,visible:el=>Boolean(el&&!el.hidden&&el.style.display!=='none'),rules,popupIds:[],root:null,raf:0,entry,countBadge,
  requestAnimationFrame:fn=>{frames.push(fn);return frames.length},mapControlsLayout:()=>null,
  renderMap:()=>new Promise(resolve=>animations.push(resolve)),handleSquareEvent:player=>arrivals.push(player.position)
 };
 ctx.dice=ctx.rouletteButton;ctx.active=()=>players[ctx.currentPlayer];
 vm.createContext(ctx);
 const start=game.indexOf('window.Missions?.attach({'),end=game.indexOf('\n});',start)+4;
 vm.runInContext(game.slice(start,end),ctx);
 for(const name of ['ready','refresh'])vm.runInContext(extract(missions,name),ctx);
 for(const name of ['moveOneStep','moveDicePlayerToSquare','finishDiceMovement','highlightDiceReachableSquares','clearDiceReachableClickHandlers'])vm.runInContext(extract(game,name),ctx);
 const refresh=()=>{ctx.refresh();while(frames.length)frames.shift()()};ctx.renderTurn=refresh;
 const tap=()=>{for(const fn of [...handlers])fn()};
 const advance=async()=>{assert.ok(animations.length,'missing movement animation');animations.shift()();for(let i=0;i<12;i++)await Promise.resolve();refresh()};
 refresh();return {ctx,players,entry,action,animations,arrivals,checkpoints,refresh,tap,advance};
}

for(const item of [false,true]){
 test((item?'item':'normal')+' direction selection and one-step animation retain the mission button',async()=>{
  const h=missionMovementRuntime(item),{ctx,entry,players,refresh}=h;
  assert.equal(entry.hidden,false);
  ctx.window.isSquareMovementInProgress=true;
  const step=ctx.moveOneStep(players[0],2);refresh();assert.equal(entry.hidden,false);
  await h.advance();await step;assert.equal(entry.hidden,false);assert.equal(ctx.diceMovementState.autoMoving,false);
  ctx.window.isSquareMovementInProgress=false;refresh();assert.equal(entry.hidden,false);
  assert.deepEqual(players.map(p=>p.money),[100000,100000]);
 });
 test((item?'item':'normal')+' tapping a destination hides missions for every automatic step and resets on the next turn',async()=>{
  const h=missionMovementRuntime(item),{ctx,entry,players,action,refresh}=h;
  ctx.highlightDiceReachableSquares(players[0],3);assert.equal(entry.hidden,false);
  h.tap();assert.equal(ctx.diceMovementState.autoMoving,true);assert.equal(entry.hidden,true);assert.equal(ctx.ready(),false);
  h.tap();assert.equal(h.animations.length,1,'double tap started another route');
  for(const position of [2,3,4]){assert.equal(players[0].position,position);assert.equal(entry.hidden,true);await h.advance()}
  assert.equal(ctx.diceMovementState.active,false);assert.equal(ctx.diceMovementState.autoMoving,false);
  assert.equal(ctx.window.isSquareMovementInProgress,false);assert.equal(ctx.remainingSteps,0);assert.equal(action.phase,'arrival');
  assert.deepEqual(h.arrivals,[4]);assert.deepEqual(h.checkpoints,['arrival']);
  assert.deepEqual(players.map(p=>p.money),[100000,100000]);assert.equal(players[1].position,1);
  ctx.currentPlayer=1;ctx.rouletteButton.disabled=false;ctx.inventoryButton.disabled=false;refresh();assert.equal(entry.hidden,false,'mission button did not return on next turn');
 });
}

test('invalid or cancelled automatic routes do not leave missions hidden during normal movement',async()=>{
 const h=missionMovementRuntime(),{ctx,entry,players,refresh}=h;
 ctx.moveDicePlayerToSquare(players[0],[9,4]);refresh();assert.equal(entry.hidden,false);assert.equal(h.animations.length,0);
 ctx.highlightDiceReachableSquares(players[0],3);h.tap();assert.equal(entry.hidden,true);
 ctx.diceMovementState.autoMoving=false;ctx.window.isSquareMovementInProgress=false;refresh();assert.equal(entry.hidden,false);
 await h.advance();assert.equal(entry.hidden,false);assert.deepEqual(h.arrivals,[]);assert.equal(h.animations.length,0);
});
