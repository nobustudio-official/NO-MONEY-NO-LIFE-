const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
function fixture(){
 const listeners=new Map(),window={addEventListener:(type,handler,options)=>{assert.equal(options.capture,true);assert.equal(options.passive,false);listeners.set(type,handler);}},module={exports:{}};
 vm.runInNewContext(fs.readFileSync(require.resolve('../cpu-input'),'utf8'),{window,module,console});let locked=true,cancelled=0;
 const input=module.exports.attach({locked:()=>locked,onLock:()=>cancelled++});
 function event(type,extra={}){let prevented=0,stopped=0;listeners.get(type)({isTrusted:true,type,cancelable:true,preventDefault:()=>prevented++,stopImmediatePropagation:()=>stopped++,...extra});return {prevented,stopped};}
 return {input,event,setLocked:v=>locked=v,cancelled:()=>cancelled};
}
test('trusted taps, gestures, wheel, long-press starts and keyboard edits are blocked',()=>{
 const f=fixture();for(const type of ['pointerdown','pointerup','pointermove','mousedown','mousemove','mouseup','click','dblclick','contextmenu','touchstart','touchmove','touchend','wheel','keydown','keyup','beforeinput','dragstart','drop'])assert.deepEqual(f.event(type),{prevented:1,stopped:1});assert.equal(f.cancelled(),1);
});
test('existing synthetic callbacks remain usable during CPU control',()=>{
 const f=fixture();assert.deepEqual(f.event('click',{isTrusted:false}),{prevented:0,stopped:0});
});
test('input returns immediately when the lock is released',()=>{
 const f=fixture();f.event('click');f.setLocked(false);assert.deepEqual(f.event('pointerdown'),{prevented:0,stopped:0});assert.deepEqual(f.event('click'),{prevented:0,stopped:0});f.setLocked(true);f.event('click');assert.equal(f.cancelled(),2);
});
test('non-cancelable events still stop propagation without changing disabled state',()=>{
 const f=fixture(),button={disabled:false};assert.deepEqual(f.event('pointermove',{cancelable:false,target:button}),{prevented:0,stopped:1});assert.equal(button.disabled,false);
});
test('browser shortcuts are available; trusted text edits remain blocked',()=>{
 const f=fixture();assert.deepEqual(f.event('keydown',{ctrlKey:true,key:'r'}),{prevented:0,stopped:0});assert.deepEqual(f.event('beforeinput'),{prevented:1,stopped:1});
});
test('disposing or replacing the guard leaves no old lock behind',()=>{
 const f=fixture();f.input.dispose();assert.deepEqual(f.event('click'),{prevented:0,stopped:0});
});
