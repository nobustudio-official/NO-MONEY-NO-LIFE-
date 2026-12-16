const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
function setup(){
 const contents={1:{category:'move',diceCount:2,price:5000},3:{category:'move',diceCount:4,price:40000},9:{category:'passive'},13:{},19:{},24:{},25:{},28:{},29:{},30:{duplicable:false},31:{},32:{},33:{duplicable:false}};
 let turn=1;const window={getCurrentTurn:()=>turn};vm.runInNewContext(fs.readFileSync(require.resolve('../cpu-items'),'utf8'),{window,ITEM_CONTENTS:contents,SpecialItemRules:{destinations:[{id:3}],average:players=>players.reduce((a,p)=>a+p.money,0)/players.length}});
 const actor={money:100000,position:20,inventory:[1],magic:[1]};const opponent={money:200000,position:30,inventory:[]};
 return {api:window.CpuItems,actor,opponent,context:{players:[actor,opponent],distance:id=>id},next:()=>turn++};
}
test('CPU holds sealed, passive and underground items',()=>{
 const f=setup();f.actor.inventory=[9];assert.equal(f.api.plan(f.actor,f.context),null);f.actor.inventory=[1];f.actor.itemSealedThisTurn=true;assert.equal(f.api.plan(f.actor,f.context),null);f.actor.itemSealedThisTurn=false;f.actor.underground={};assert.equal(f.api.plan(f.actor,f.context),null);
});
test('CPU prefers useful immunity and does not waste a second one',()=>{
 const f=setup();f.actor.inventory=[1,31];assert.equal(f.api.plan(f.actor,f.context).id,31);f.actor.disadvantageImmunityActive=true;assert.equal(f.api.plan(f.actor,f.context).id,1);
});
test('six-only preparation is used before an available multi-die movement item',()=>{
 const f=setup();f.actor.inventory=[1,28];assert.equal(f.api.plan(f.actor,f.context).id,28);
});
test('an item goes through the registered use handler at most once per turn',()=>{
 const f=setup();let used=0;const candidate=f.api.plan(f.actor,f.context);f.api.prepare(f.actor,candidate);const command=f.api.command(f.actor,[{id:1,useButton:{cpuUse:()=>used++,disabled:false}}]);command.run();assert.equal(used,1);assert.equal(f.api.command(f.actor,[{id:1,useButton:{cpuUse:()=>used++,disabled:false}}]),null);assert.equal(f.api.plan(f.actor,f.context),null);f.next();assert.equal(f.api.plan(f.actor,f.context).id,1);
});
test('CPU does not target underground or protected opponents with robbery',()=>{
 const f=setup();f.actor.inventory=[13,19];f.opponent.underground={};assert.equal(f.api.plan(f.actor,f.context),null);delete f.opponent.underground;f.opponent.disadvantageImmunityActive=true;assert.equal(f.api.plan(f.actor,f.context),null);delete f.opponent.disadvantageImmunityActive;assert.equal(f.api.plan(f.actor,f.context).id,13);
});
test('averaging is held unless it increases the CPU cash meaningfully',()=>{
 const f=setup();f.actor.inventory=[25];f.actor.money=300000;assert.equal(f.api.plan(f.actor,f.context),null);f.actor.money=10000;assert.equal(f.api.plan(f.actor,f.context).id,25);
});
test('a CPU reads an owned book only once, without exposing future event data',()=>{
 const f=setup();f.actor.inventory=[30];f.api.prepare(f.actor,{id:30});f.api.command(f.actor,[{id:30,useButton:{cpuUse(){},disabled:false}}]).run();f.next();assert.equal(f.api.plan(f.actor,f.context),null);
});
