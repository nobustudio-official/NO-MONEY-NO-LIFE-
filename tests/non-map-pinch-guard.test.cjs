const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../non-map-pinch-guard.js'),'utf8');
function runtime(){
 const listeners=new Map(),attrs=new Set();let active=true,notify;
 const root={toggleAttribute(name,on){on?attrs.add(name):attrs.delete(name)},hasAttribute:name=>attrs.has(name)};
 let mission,list;
 class Element{
  constructor(role){this.role=role;}
  closest(selector){
   if(selector==='.game-screen .map-area')return this.role==='map'?this:null;
   if(selector==='#missionsOverlay')return ['mission','list','row','detail','close'].includes(this.role)?mission:null;
   if(selector==='#missionsOverlay [data-close]')return this.role==='close'?this:null;
   if(selector==='#missionsOverlay .ms-list')return ['list','row'].includes(this.role)?list:null;
   if(selector.includes(','))return (this.role==='inventory'||this.closest('#missionsOverlay'))?this:null;
   return null;
  }
 }
 mission=new Element('mission');list=new Element('list');Object.assign(list,{scrollTop:100,scrollHeight:600,clientHeight:200});
 const targets={mission,list,row:new Element('row'),detail:new Element('detail'),close:new Element('close'),map:new Element('map'),inventory:new Element('inventory')};
 const document={documentElement:root,querySelector:()=>active?{}:null,addEventListener(type,fn){if(!listeners.has(type))listeners.set(type,[]);listeners.get(type).push(fn)}};
 class MutationObserver{constructor(fn){notify=fn}observe(){}}
 vm.runInNewContext(source,{document,Element,MutationObserver});
 const emit=(type,target,values={})=>{const event={type,target,cancelable:true,defaultPrevented:false,touches:[],deltaX:0,deltaY:0,ctrlKey:false,preventDefault(){this.defaultPrevented=true},...values};for(const fn of listeners.get(type)||[])fn(event);return event.defaultPrevented};
 const touch=(type,target,y,x=50)=>emit(type,target,{touches:[{identifier:1,clientX:x,clientY:y}]});
 return {targets,list,emit,touch,setActive(value){active=value;notify()}};
}
test('mission list keeps native vertical scrolling and blocks chaining at both edges',()=>{
 const f=runtime(),row=f.targets.row;
 assert.equal(f.touch('touchstart',row,100),false);
 assert.equal(f.touch('touchmove',row,80),false);
 f.list.scrollTop=400;assert.equal(f.touch('touchmove',row,60),true);
 assert.equal(f.touch('touchmove',row,90),false,'can reverse away from bottom');
 f.list.scrollTop=0;assert.equal(f.touch('touchmove',row,110),true);
 assert.equal(f.touch('touchmove',row,80),false,'can reverse away from top');
});
test('detail-pane drags and lists without overflow cannot scroll the browser; taps remain native',()=>{
 const f=runtime();assert.equal(f.touch('touchstart',f.targets.detail,100),false);
 assert.equal(f.touch('touchmove',f.targets.detail,80),true);
 f.list.scrollHeight=f.list.clientHeight;f.touch('touchstart',f.targets.row,100);
 assert.equal(f.touch('touchmove',f.targets.row,80),true);
 f.emit('touchend',f.targets.row);
});
test('mission wheel input scrolls the list only when it can consume the gesture',()=>{
 const f=runtime(),row=f.targets.row;
 assert.equal(f.emit('wheel',row,{deltaY:50}),false);
 f.list.scrollTop=400;assert.equal(f.emit('wheel',row,{deltaY:50}),true);
 f.list.scrollTop=0;assert.equal(f.emit('wheel',row,{deltaY:-50}),true);
 assert.equal(f.emit('wheel',f.targets.detail,{deltaY:50}),true);
 assert.equal(f.emit('wheel',row,{deltaX:50,deltaY:1}),true);
});
test('pinch fallback and Ctrl+wheel lock missions without taking over map zoom or legacy single-finger scrolling',()=>{
 const f=runtime();assert.equal(f.emit('wheel',f.targets.row,{ctrlKey:true,deltaY:1}),true);
 assert.equal(f.emit('wheel',f.targets.map,{ctrlKey:true,deltaY:1}),false);
 assert.equal(f.emit('wheel',f.targets.inventory,{ctrlKey:true,deltaY:1}),true);
 assert.equal(f.emit('gesturestart',f.targets.row),true);
 assert.equal(f.emit('gesturestart',f.targets.map),false);
 for(const type of ['touchstart','touchmove']){
  const touches=[{identifier:1,clientX:50,clientY:50},{identifier:2,clientX:80,clientY:50}];
  assert.equal(f.emit(type,f.targets.row,{touches}),true);
  assert.equal(f.emit(type,f.targets.map,{touches}),false);
 }
 assert.equal(f.touch('touchstart',f.targets.inventory,100),false);
 assert.equal(f.touch('touchmove',f.targets.inventory,80),false);
});
test('outside missions and before the game starts, existing browser and map gestures remain unchanged',()=>{
 const f=runtime();f.touch('touchstart',f.targets.row,100);f.emit('touchcancel',f.targets.row);
 assert.equal(f.touch('touchstart',f.targets.map,100),false);
 assert.equal(f.touch('touchmove',f.targets.map,80),false);
 f.setActive(false);
 assert.equal(f.touch('touchstart',f.targets.detail,100),false);
 assert.equal(f.touch('touchmove',f.targets.detail,80),false);
 assert.equal(f.emit('wheel',f.targets.row,{ctrlKey:true,deltaY:20}),false);
 assert.equal(f.emit('gesturestart',f.targets.row),false);
});

test('only mission close taps tolerate slight total finger movement; scrolling and zoom guards remain',()=>{
 const f=runtime(),close=f.targets.close;
 assert.equal(f.touch('touchstart',close,100),false);
 for(const y of [101,104,108])assert.equal(f.touch('touchmove',close,y),false,'small close movement should retain native click');
 assert.equal(f.touch('touchmove',close,109),true,'cumulative drag must not be treated as a tap');
 f.emit('touchcancel',close);f.touch('touchstart',close,200);
 assert.equal(f.touch('touchmove',close,204,54),false,'small diagonal close movement');
 assert.equal(f.touch('touchmove',close,207,57),true,'larger diagonal drag remains blocked');
 f.emit('touchend',close);f.touch('touchstart',f.targets.detail,100);
 assert.equal(f.touch('touchmove',f.targets.detail,101),true,'other mission panes must retain their scroll lock');
 const touches=[{identifier:1,clientX:50,clientY:50},{identifier:2,clientX:80,clientY:50}];
 assert.equal(f.emit('touchstart',close,{touches}),true,'close still blocks native pinch');
 assert.equal(f.emit('gesturestart',close),true);
 assert.equal(f.emit('wheel',close,{ctrlKey:true,deltaY:10}),true);
});
