// Isolated component fixtures only. Never starts a match or advances dividends/endings.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),{spawn}=require('node:child_process');
const setupOnly=process.argv.includes('--setup-only');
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
  await call('Page.navigate',{url:`http://127.0.0.1:${server.address().port}/tests/cpu-browser.html${setupOnly?'?setup-only=1':''}`});
  let report;
  for(let i=0;i<900;i++){
   report=await evaluate(`(()=>{try{return JSON.parse(document.getElementById('report')?.textContent)}catch{return null}})()`);
   if(report?.complete)break;await new Promise(r=>setTimeout(r,100));
  }
  fs.writeFileSync(path.join(output,'cpu-browser-report.json'),JSON.stringify(report,null,2));
  if(!report?.complete)throw Error('CPU component tests timed out');

  if(setupOnly&&report.failures.length===0){
   const bounds=await evaluate(`(()=>{const r=document.getElementById('fixture').getBoundingClientRect();return {x:r.x+scrollX,y:r.y+scrollY,width:r.width,height:r.height,scale:1};})()`);
   const shot=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,clip:bounds});
   fs.writeFileSync(path.join(output,'cpu-toggle-393x852.png'),Buffer.from(shot.data,'base64'));
  }
  console.log(JSON.stringify({passed:report.results.length,failures:report.failures}));
  if(report.failures.length)throw Error('CPU component regression failed');
  await send('Browser.close').catch(()=>{});
 }finally{socket?.close();child.kill();server.close();}
}
main().catch(error=>{console.error(error);server.close();process.exitCode=1;});
