// Trusted input in an isolated fixture. No match, dividend or ending is advanced.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),{spawn}=require('node:child_process');
const root=path.resolve(__dirname,'..'),output=process.argv[2]?path.resolve(process.argv[2]):fs.mkdtempSync(path.join(os.tmpdir(),'nmnl-cpu-report-'));
const server=http.createServer((req,res)=>{
 const name=decodeURIComponent(new URL(req.url,'http://localhost').pathname.slice(1)),file=path.resolve(root,name);
 if(!file.startsWith(root+path.sep)||name.split('/').some(part=>part.startsWith('.'))){res.writeHead(404).end();return;}
 const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webp':'image/webp','.png':'image/png','.mp3':'audio/mpeg','.wav':'audio/wav','.woff2':'font/woff2'};
 fs.readFile(file,(error,data)=>{if(error)res.writeHead(404).end();else{res.setHeader('Content-Type',mime[path.extname(file)]||'application/octet-stream');res.end(data);}});
});
async function main(){
 fs.mkdirSync(output,{recursive:true});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const child=spawn(process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',[
  '--headless=new','--no-first-run','--no-default-browser-check','--mute-audio','--autoplay-policy=no-user-gesture-required',
  '--disable-background-networking','--disable-background-timer-throttling','--disable-renderer-backgrounding',
  '--remote-debugging-port=0','--user-data-dir='+fs.mkdtempSync(path.join(os.tmpdir(),'nmnl-cpu-chrome-')),'about:blank'
 ],{windowsHide:true});let socket;
 try{
  const endpoint=await new Promise((resolve,reject)=>{let stderr='';const timer=setTimeout(()=>reject(Error('Chrome startup timed out: '+stderr.slice(-500))),15000);child.once('error',reject);child.stderr.on('data',data=>{stderr+=data;const url=stderr.match(/DevTools listening on (ws:\/\/\S+)/)?.[1];if(url){clearTimeout(timer);resolve(url);}});});
  socket=new WebSocket(endpoint);await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true});});
  let next=0;const pending=new Map();
  socket.addEventListener('message',event=>{const m=JSON.parse(event.data),p=pending.get(m.id);if(!p)return;pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Error(m.error.message)):p.resolve(m.result);});
  const send=(method,params={},sessionId)=>new Promise((resolve,reject)=>{const id=++next,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout: '+method));},20000);pending.set(id,{resolve,reject,timer});socket.send(JSON.stringify({id,method,params,sessionId}));});
  const {targetId}=await send('Target.createTarget',{url:'about:blank'}),{sessionId}=await send('Target.attachToTarget',{targetId,flatten:true});
  const call=(method,params)=>send(method,params,sessionId);
  const evaluate=async expression=>{const r=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;};
  await call('Page.enable');await call('Emulation.setDeviceMetricsOverride',{width:852,height:393,deviceScaleFactor:1,mobile:false});

  await call('Page.navigate',{url:`http://127.0.0.1:${server.address().port}/tests/cpu-input-browser.html`});
  for(let i=0;i<400&&!await evaluate('window.cpuInputReady');i++)await new Promise(r=>setTimeout(r,50));
  if(!await evaluate('window.cpuInputReady'))throw Error('Input fixture did not load');
  const results=[],failures=[],check=(v,message)=>{if(!v)throw Error(message);},pause=ms=>new Promise(r=>setTimeout(r,ms));
  const command=code=>evaluate('cpuInputFixture.'+code),state=()=>command('state()');
  const point=id=>command('point('+JSON.stringify(id)+')');
  async function click(id,button='left'){const p=await point(id);await call('Input.dispatchMouseEvent',{type:'mousePressed',...p,button,clickCount:1});await call('Input.dispatchMouseEvent',{type:'mouseReleased',...p,button,clickCount:1});await pause(30);}
  async function drag(){const p=await point('gesture-probe');await call('Input.dispatchMouseEvent',{type:'mousePressed',...p,button:'left',clickCount:1});await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:p.x+20,y:p.y+20,buttons:1});await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:p.x+20,y:p.y+20,button:'left',clickCount:1});}
  async function wheel(){const p=await point('scroll-probe');await call('Input.dispatchMouseEvent',{type:'mouseWheel',...p,deltaX:0,deltaY:150});await pause(100);}
  async function type(){await command('focus()');await call('Input.dispatchKeyEvent',{type:'keyDown',key:'x',code:'KeyX',text:'x',windowsVirtualKeyCode:88});await call('Input.dispatchKeyEvent',{type:'keyUp',key:'x',code:'KeyX',windowsVirtualKeyCode:88});}
  async function touch(hold=30){const p=await point('gesture-probe');await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{...p,id:0}]});await pause(hold);await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await pause(30);}
  async function test(name,run){try{await run();results.push(name);}catch(error){failures.push(name+': '+error.message);}fs.writeFileSync(path.join(output,'cpu-input-browser-report.json'),JSON.stringify({results,failures},null,2));}
  await call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2});
  await test('CPU thinking blocks real mouse, wheel, keyboard, touch and long press without disabling controls',async()=>{
   await command("reset('wait')");await click('input-probe');await wheel();await type();await touch(680);await click('gesture-probe','right');await drag();const s=await state();check(s.locked&&s.clicks===0&&s.scroll===0&&s.value===''&&s.starts===0&&s.longPress===0&&s.menus===0&&s.mouseStarts===0&&s.mouseMoves===0&&s.mouseEnds===0&&!s.disabled,JSON.stringify(s));
  });
  await test('CPU ownership cancels an existing map mouse drag without changing normal human dragging',async()=>{
   await command("reset('wait',0)");await drag();check((await state()).mouseStarts===1,'human mouse drag blocked');
   await evaluate(`(()=>{const w=document.getElementById('fixture').contentWindow;w.eval("mapMouseDragging=true;mapMouseDragMoved=true");})()`);
   await command('actor(1)');await click('input-probe');check(await evaluate(`document.getElementById('fixture').contentWindow.eval('!mapMouseDragging&&!mapMouseDragMoved')`),'old drag survived CPU takeover');
  });
  await test('CPU commands continue through the existing callback while physical input is locked',async()=>{
   await command("reset('command')");await command('advance(11)');await pause(20);const s=await state();check(s.locked&&s.clicks===101,JSON.stringify(s));
  });
  await test('a human turn supports trusted clicks, typing, scrolling and map-style long presses',async()=>{
   await command("reset('wait',0)");await click('input-probe');await type();await wheel();await touch(680);const s=await state();check(!s.locked&&s.clicks===1&&s.value==='x'&&s.scroll>0&&s.longPress===1,JSON.stringify(s));
  });
  await test('manual results and a human recipient in a CPU turn unlock immediately',async()=>{
   await command("reset('manual-decision')");await click('input-probe');check((await state()).clicks===1,'manual result was blocked');await command("reset('human-decision')");await click('input-probe');check((await state()).clicks===1,'human recipient was blocked');await command("reset('wait')");await command('manual(true)');await click('input-probe');check((await state()).clicks===1,'global manual boundary was blocked');
  });
  await test('no-progress takeover permits trusted input and remains manual in the same turn',async()=>{
   await command("reset('wait')");await command('advance(101)');await click('input-probe');await command("mode('command')");await command('ready()');await command('advance(1000)');const s=await state();check(!s.locked&&s.status.paused&&s.clicks===1&&s.notice,JSON.stringify(s));
  });
  await test('action errors release input immediately',async()=>{
   await command("reset('error')");await command('advance(11)');await pause(20);await click('input-probe');const s=await state();check(!s.locked&&s.clicks===1&&s.status.reason==='action-error',JSON.stringify(s));
  });
  await test('a hung Promise releases input and a late resolution does not double-execute',async()=>{
   await command("reset('hang')");await command('advance(11)');await pause(20);await command('advance(101)');await command('advance(101)');await click('input-probe');await command('resolve()');await pause(20);await command('advance(1000)');const s=await state();check(!s.locked&&s.clicks===101&&s.status.paused,JSON.stringify(s));
  });
  // Query a recovery button through its parent: the fixture point helper accepts IDs.
  await test('the recovery button is usable while the CPU operation is suspended',async()=>{
   await evaluate(`(()=>{const w=document.getElementById('fixture').contentWindow;w.document.querySelector('#cpu-takeover-notice button').id='recovery-probe';w.GameActionInput.begin('dice','fixture','dice');w.__recoveryTraps=0;w.__trap=event=>{if(event.target.closest('#cpu-takeover-notice')){w.__recoveryTraps++;event.preventDefault();event.stopImmediatePropagation();}};w.document.addEventListener('click',w.__trap,true);})()`);
   await click('recovery-probe');await click('recovery-probe');check((await state()).recovery===1,'recovery clicked twice or blocked');
   check(await evaluate(`document.getElementById('fixture').contentWindow.__recoveryTraps`)===0,'a scene consumed the recovery click');
   await command('resolveRecovery()');await evaluate(`(()=>{const w=document.getElementById('fixture').contentWindow;w.GameActionInput.reset();w.document.removeEventListener('click',w.__trap,true);})()`);
  });
  await test('new turns clear the override, then restore CPU control; disposal always unlocks',async()=>{
   await command('actor(0)');await click('input-probe');check(!(await state()).locked,'human next turn stayed locked');await command('actor(1)');await click('input-probe');check((await state()).locked,'next CPU turn did not lock');await command('dispose()');const before=(await state()).clicks;await click('input-probe');check((await state()).clicks===before+1,'old guard survived disposal');
  });
  await test('production timer stops a genuinely unresolved action and restores real input',async()=>{
   await command("reset('production')");await click('input-probe');check((await state()).clicks===0,'initial CPU input was not locked');
   const began=Date.now();let s;do{await pause(150);s=await state();}while(!s.status?.paused&&Date.now()-began<18500);
   check(s.status?.paused&&!s.locked&&s.clicks===100,JSON.stringify(s));await click('input-probe');check((await state()).clicks===101,'physical input remained locked after timeout');await command('resolve()');await pause(200);check((await state()).clicks===101,'late operation restarted automation');await command('dispose()');
  });
  console.log(JSON.stringify({passed:results.length,failures}));if(failures.length)throw Error('CPU trusted-input regression failed');
  await send('Browser.close').catch(()=>{});
 }finally{socket?.close();child.kill();server.close();}
}
main().catch(error=>{console.error(error);server.close();process.exitCode=1;});
