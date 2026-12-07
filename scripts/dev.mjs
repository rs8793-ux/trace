import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const children=[spawn(process.execPath,['--env-file-if-exists=.env','server/index.mjs','--port','5174'],{cwd:root,stdio:'inherit'}),spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','5173'],{cwd:root,stdio:'inherit'})];
let closing=false;
function stop(code=0){if(closing)return;closing=true;for(const child of children)child.kill('SIGTERM');setTimeout(()=>process.exit(code),150);}
for(const c of children){c.on('error',e=>{console.error(e.message);stop(1)});c.on('exit',code=>{if(!closing)stop(code||0)});}
process.on('SIGINT',()=>stop());process.on('SIGTERM',()=>stop());
