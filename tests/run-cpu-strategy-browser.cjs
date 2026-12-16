// Isolated component tests only; no public dividend/ending or live save operations.
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
const shared=path.join(__dirname,'run-cpu-browser.cjs');
const source=fs.readFileSync(shared,'utf8').replaceAll('cpu-browser.html','cpu-strategy-browser.html').replaceAll('cpu-browser-report.json','cpu-strategy-browser-report.json');
const run=new Module(shared);run.filename=shared;run.paths=Module._nodeModulePaths(__dirname);run._compile(source,shared);
