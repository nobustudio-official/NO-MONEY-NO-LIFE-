const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {create}=require('../se-sync');const rules=require('../cpu-rules');
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function fixture({native=false,decode}={}){
 class Audio extends EventTarget {
  constructor(src){super();this.src=src;this.paused=true;this.currentTime=0;this.plays=0;}
  play(){this.plays++;this.paused=false;return this.fail?Promise.reject(Error('blocked')):Promise.resolve();}
  pause(){this.paused=true;}
 }
 let clock=0;const sources=[];const connection={connect(){},disconnect(){}};
 class AudioContext {
  constructor(){this.state='running';this.destination={};}
  get currentTime(){return clock/1000;}
  decodeAudioData(){return decode?decode():Promise.resolve({duration:40});}
  createGain(){return {...connection,gain:{value:1}};}
  createBufferSource(){const source={...connection,start(){},stop(){}};sources.push(source);return source;}
 }
 const root={HTMLMediaElement:Audio,Event,AudioContext:native?null:AudioContext,fetch:async()=>({ok:true,arrayBuffer:async()=>new ArrayBuffer(0)})};
 const se=create(root,{});if(!native)se.unlock();
 const cpuWindow={},module={exports:{}};vm.runInNewContext(fs.readFileSync(require.resolve('../cpu-controller'),'utf8'),{window:cpuWindow,module,console,setTimeout,clearTimeout,setInterval,clearInterval});
 const cpu=module.exports,players=[{controlType:'cpu'},{controlType:'human'}];let actor=0,stamp='1',calls=0;
 const context={players:()=>players,stamp:()=>stamp,activeIndex:()=>actor,voice:()=>se.voiceActivity()};
 cpu.provider('voice-test',()=>({owner:actor,key:'line',choices:[{id:'next',run:()=>calls++}]}),100);
 const driver=cpu.create(context,{rules,now:()=>clock,delay:650,timeout:15000});
 return {Audio,se,sources,driver,context,cpu,setTime:t=>clock=t,calls:()=>calls,setActor:n=>actor=n,setStamp:s=>stamp=s};
}
test('voice loading is visible before decoding, and Web Audio completion clears it',async()=>{
 let resolve;const f=fixture({decode:()=>new Promise(r=>resolve=r)}),a=new f.Audio('sounds/ガイド/討伐アナウンス1.mp3');
 const playing=f.se.playLocal(a);assert.equal(f.se.voiceActivity().active,true);assert.match(f.se.voiceActivity().key,/loading/);await flush();resolve({duration:40});await playing;
 const key=f.se.voiceActivity().key;f.setTime(1000);assert.notEqual(f.se.voiceActivity().key,key);assert.equal(a.plays,0);f.sources[0].onended();assert.equal(f.se.voiceActivity().active,false);
});
test('native voice ends, pauses, errors and playback rejection release the wait',async()=>{
 for(const event of ['ended','error','pause','rejection']){const f=fixture({native:true}),a=new f.Audio('sounds/voices/バイト/居酒屋1.mp3');a.fail=event==='rejection';await f.se.playLocal(a).catch(()=>{});if(a.fail){assert.equal(f.se.voiceActivity().active,false);continue;}assert.equal(f.se.voiceActivity().active,true);if(event==='pause')a.pause();else a.dispatchEvent(new Event(event));assert.equal(f.se.voiceActivity().active,false);}
});
test('direct native guide playback and encoded URLs are tracked without restarting audio',async()=>{
 const f=fixture({native:true}),a=new f.Audio('https://example.test/sounds/'+encodeURIComponent('ガイド')+'/voice.mp3?v=1');await a.play();assert.equal(f.se.voiceActivity().active,true);f.setTime(1000);a.currentTime=1;assert.match(f.se.voiceActivity().key,/:10$/);assert.equal(a.plays,1);a.dispatchEvent(new Event('ended'));assert.equal(f.se.voiceActivity().active,false);
});
test('all three shop voices, BGM and looping dice SE are excluded',async()=>{
 const f=fixture();for(const path of ['sounds/voices/マス/魔法店員.mp3','sounds/voices/マス/アイテム店員.mp3','sounds/voices/マス/不動産店員.mp3','BGM/草原.mp3','sounds/サイコロ.wav']){const a=new f.Audio(path);a.loop=true;await f.se.playLocal(a);assert.equal(f.se.voiceActivity().active,false,path);f.se.stop(a);}
});
test('stopping a pending decode cannot resurrect a voice or clear its replacement',async()=>{
 const decodes=[];const f=fixture({decode:()=>new Promise(r=>decodes.push(r))}),a=new f.Audio('sounds/ガイド/a.mp3');const first=f.se.playLocal(a);await flush();f.se.stop(a);assert.equal(f.se.voiceActivity().active,false);a.src='sounds/ガイド/b.mp3';const second=f.se.playLocal(a);await flush();decodes[0]({duration:1});await first;assert.equal(f.se.voiceActivity().active,true);decodes[1]({duration:1});await second;assert.equal(f.sources.length,1);f.sources[0].onended();assert.equal(f.se.voiceActivity().active,false);
});
test('expired decoded cues do not retain the voice wait',async()=>{
 let resolve;const f=fixture({decode:()=>new Promise(r=>resolve=r)}),a=new f.Audio('sounds/ガイド/a.mp3');const pending=f.se.playLocal(a,0);await flush();resolve({duration:1});await pending;assert.equal(f.se.voiceActivity().active,false);assert.equal(f.sources.length,0);
});
test('overlapping voices wait until both finish',async()=>{
 const f=fixture();await Promise.all(['a','b'].map(name=>f.se.playLocal(new f.Audio('sounds/ガイド/'+name+'.mp3'))));f.sources[0].onended();assert.equal(f.se.voiceActivity().active,true);f.sources[1].onended();assert.equal(f.se.voiceActivity().active,false);
});
test('CPU waits through a long progressing voice, then uses its ordinary delay',async()=>{
 const f=fixture(),a=new f.Audio('sounds/ガイド/a.mp3');await f.se.playLocal(a);for(let t=0;t<=30000;t+=500){f.setTime(t);f.driver.tick();await flush();assert.equal(f.calls(),0);assert.equal(f.driver.shouldLock(),true);assert.equal(f.driver.state().paused,false);}f.sources[0].onended();f.driver.tick();f.setTime(30649);f.driver.tick();await flush();assert.equal(f.calls(),0);f.setTime(30650);f.driver.tick();await flush();assert.equal(f.calls(),1);
});
test('stalled voice loading retains bounded manual takeover',async()=>{
 const f=fixture({decode:()=>new Promise(()=>{})});f.se.playLocal(new f.Audio('sounds/ガイド/a.mp3'));f.driver.tick();f.setTime(15001);f.driver.tick();assert.equal(f.driver.state().paused,true);assert.equal(f.driver.shouldLock(),false);assert.equal(f.calls(),0);
});
test('a voice starting just before execution cancels the queued CPU command',async()=>{
 const f=fixture({native:true});f.driver.tick();f.setTime(650);f.driver.tick();const a=new f.Audio('sounds/voices/バイト/居酒屋1.mp3');await f.se.playLocal(a);await flush();assert.equal(f.calls(),0);a.dispatchEvent(new Event('ended'));f.setTime(700);f.driver.tick();f.setTime(1350);f.driver.tick();await flush();assert.equal(f.calls(),1);
});
test('shop voice does not delay CPU commands, and human ownership stays unlocked',async()=>{
 const f=fixture({native:true});await f.se.playLocal(new f.Audio('sounds/voices/マス/アイテム店員.mp3'));f.driver.tick();f.setTime(650);f.driver.tick();await flush();assert.equal(f.calls(),1);f.setActor(1);f.setStamp('2');await f.se.playLocal(new f.Audio('sounds/ガイド/a.mp3'));assert.equal(f.driver.shouldLock(),false);f.driver.tick();f.setTime(2000);f.driver.tick();await flush();assert.equal(f.calls(),1);
});
