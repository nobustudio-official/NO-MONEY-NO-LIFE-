// Native event-music transitions, including delayed boss/dividend loading and ending alignment.
// Uses an isolated, muted, headless Chrome profile; never opens the user's browser.
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
const root=path.resolve(__dirname,'..'),read=fs.readFile.bind(fs);
fs.readFile=function(file,...args){
 if(['ボス戦.mp3','凱旋.mp3','配当.mp3'].some(name=>path.relative(root,String(file))===path.join('BGM',name))){const callback=args.at(-1);args[args.length-1]=(error,data)=>setTimeout(()=>callback(error,data),1200);}
 return read(file,...args);
};
// GitHub Pages serves seekable byte ranges. Model that here so restored ending
// playback can seek beyond zero; the generic fixture server serves whole files only.
const http=require('node:http'),createServer=http.createServer;
http.createServer=function(listener){return createServer.call(this,(req,res)=>{
 const name=decodeURIComponent(new URL(req.url,'http://localhost').pathname.slice(1));
 if(!/^BGM\/[^/]+\.mp3$/.test(name)){listener(req,res);return;}
 fs.readFile(path.join(root,name),(error,data)=>{
  if(error){res.writeHead(404).end();return;}
  const range=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range||'');
  const start=range?Number(range[1]):0,end=range&&range[2]?Math.min(Number(range[2]),data.length-1):data.length-1;
  if(start>end||start>=data.length){res.writeHead(416,{'Content-Range':'bytes */'+data.length}).end();return;}
  const headers={'Content-Type':'audio/mpeg','Accept-Ranges':'bytes','Content-Length':end-start+1};
  if(range)headers['Content-Range']=`bytes ${start}-${end}/${data.length}`;
  res.writeHead(range?206:200,headers);res.end(data.subarray(start,end+1));
 });
})};
process.argv[3]='bgm-event-switch-browser.html';
const shared=path.join(__dirname,'run-next-indicator-browser.cjs');
const source=fs.readFileSync(shared,'utf8').replace("'--headless=new'","'--autoplay-policy=no-user-gesture-required','--headless=new'");
const run=new Module(shared);run.filename=shared;run.paths=Module._nodeModulePaths(__dirname);run._compile(source,shared);
