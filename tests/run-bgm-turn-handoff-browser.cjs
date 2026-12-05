// Actual turn handoffs with native audio and a deliberately slow incoming track.
// Uses an isolated, muted, headless Chrome profile; never opens the user's browser.
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
const root=path.resolve(__dirname,'..'),read=fs.readFile.bind(fs);
fs.readFile=function(file,...args){
 if(path.relative(root,String(file))===path.join('BGM','冒険.mp3')){const callback=args.at(-1);args[args.length-1]=(error,data)=>setTimeout(()=>callback(error,data),2200);}
 return read(file,...args);
};
process.argv[3]='bgm-turn-handoff-browser.html';
const shared=path.join(__dirname,'run-next-indicator-browser.cjs');
const source=fs.readFileSync(shared,'utf8').replace("'--headless=new'","'--autoplay-policy=no-user-gesture-required','--headless=new'");
const run=new Module(shared);run.filename=shared;run.paths=Module._nodeModulePaths(__dirname);run._compile(source,shared);
