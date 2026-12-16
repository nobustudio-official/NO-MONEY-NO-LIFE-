// Real native/Web Audio in isolated headless Chrome. No match, dividends or ending advances.
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
const shared=path.join(__dirname,'run-cpu-browser.cjs');
const source=fs.readFileSync(shared,'utf8').replaceAll('cpu-browser.html','cpu-voice-browser.html').replaceAll('cpu-browser-report.json','cpu-voice-browser-report.json');
const run=new Module(shared);run.filename=shared;run.paths=Module._nodeModulePaths(__dirname);run._compile(source,shared);
