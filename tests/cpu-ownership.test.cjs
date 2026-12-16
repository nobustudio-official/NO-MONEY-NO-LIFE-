const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
test('announcement decisions belong to the actor, not the portrait subject',()=>{
 const source=fs.readFileSync(require.resolve('../game'),'utf8'),start=source.indexOf('window.showEventPopup = function'),end=source.indexOf('\nfunction showGoldRoulette(',start);
 for(const actor of [0,1]){
  let owner,finished=0;const button={dataset:{},disabled:false,style:{}},message={innerHTML:''},popup={dataset:{},style:{},querySelector:()=>({}),classList:{contains:()=>false}};
  const context={currentPlayer:actor,players:[{},{}],localSave:null,createOnlineSyncEventId:()=>1,getPlayerCharacterIcon:()=>'',document:{getElementById:id=>id==='eventPopup'?popup:id==='eventPopupButton'?button:message},setSafeRichContent:(node,value)=>node.innerHTML=value,CpuController:{bind:(element,index)=>owner=index,buttons:()=>[]}};context.window=context;vm.createContext(context);vm.runInContext(source.slice(start,end),context);
  context.showEventPopup('item result','test',()=>finished++,{subjectIndex:1-actor});assert.equal(owner,actor);assert.equal(finished,0);button.onclick();assert.equal(finished,1);
 }
});
test('Maou battle dialogue waits for text; Maou ending always remains manual',()=>{
 const source=fs.readFileSync(require.resolve('../maou'),'utf8'),start=source.indexOf('        window.CpuController?.bind(root,'),end=source.indexOf('        root.style.display',start);assert.ok(start>=0&&end>start);
 let decision;const ending=[],context={root:{},lines:[],MAOU_CONFIG:{dialogue:{ending}},dialogueIndex:0,dialogueBusy:true,dialogueFadeBusy:false,advanceDialogue(){},window:{getCurrentPlayerIndex:()=>1,CpuController:{bind:(root,owner,get)=>decision=get}}};vm.createContext(context);vm.runInContext(source.slice(start,end),context);
 assert.equal(decision().choices.length,0);context.dialogueBusy=false;assert.equal(decision().choices.length,1);context.lines=ending;assert.equal(decision().manual,true);
});
