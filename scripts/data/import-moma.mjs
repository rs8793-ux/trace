/** Download MoMA's official CC0 metadata and normalize it without downloading images. */
import {mkdir,writeFile,stat} from 'node:fs/promises';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {spawn} from 'node:child_process';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const raw=path.join(root,'data/raw');await mkdir(raw,{recursive:true});
const headers={'User-Agent':'Trace/1.0 (personal educational archive)','Accept':'application/json'};
const report={source:'https://github.com/MuseumofModernArt/collection',license:'CC0-1.0, metadata only; images are excluded',retrievedAt:new Date().toISOString(),files:[]};
for(const name of ['Artworks.csv','Artists.csv']){
 const metaResponse=await fetch(`https://api.github.com/repos/MuseumofModernArt/collection/contents/${name}`,{headers,signal:AbortSignal.timeout(30000)});
 if(!metaResponse.ok)throw new Error(`MoMA file manifest HTTP ${metaResponse.status}`);
 const meta=await metaResponse.json();if(meta.size>100*1024*1024)throw new Error(`${name} exceeds the bounded 100 MB import limit.`);
 const dest=path.join(raw,`moma-${name}`);let cached=false;try{cached=(await stat(dest)).size===meta.size;}catch{}
 if(!cached){const response=await fetch(meta.download_url,{headers:{'User-Agent':headers['User-Agent']},signal:AbortSignal.timeout(180000)});if(!response.ok)throw new Error(`MoMA download HTTP ${response.status}`);await pipeline(Readable.fromWeb(response.body),fs.createWriteStream(dest));}
 const size=(await stat(dest)).size;if(size!==meta.size)throw new Error(`${name} size did not match the official manifest.`);
 report.files.push({name,size,gitBlobSha:meta.sha,url:meta.download_url,localPath:`data/raw/moma-${name}`});
 console.log(`DOWNLOADED ${name}: ${size} bytes`);
}
await writeFile(path.join(root,'data/moma-source.json'),JSON.stringify(report,null,2));
const python=process.env.TRACE_PYTHON||'python3';
await new Promise((resolve,reject)=>{const p=spawn(python,[path.join(root,'scripts/data/normalize-moma.py')],{cwd:root,stdio:'inherit'});p.on('error',reject);p.on('exit',code=>code===0?resolve():reject(new Error(`MoMA normalization exited ${code}`)));});
