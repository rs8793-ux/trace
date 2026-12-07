// Builds the read-only Trace showcase for GitHub Pages into dist/showcase.
// It runs the normal Vite build in showcase mode, then copies the chosen reports out of the running Trace server
// into dist/showcase/snapshot. Photos are turned upright, shrunk and re-saved without camera or location data.
//
// Usage (with Trace running):  npm run showcase -- <report id or its first characters> [more ids]
// Options: --server=http://localhost:5173  --base=/trace/
import { spawnSync } from 'node:child_process';
import { mkdir, writeFile, rm, readdir, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pythonExecutable } from '../../recognition/engine.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const out = path.join(root, 'dist/showcase');
const snapshot = path.join(out, 'snapshot');
const args = process.argv.slice(2);
const option = (name, fallback) => (args.find(arg => arg.startsWith(`--${name}=`)) || `=${fallback}`).split('=').slice(1).join('=');
const server = option('server', 'http://localhost:5173').replace(/\/$/, '');
const base = option('base', '/trace/');
const wanted = args.filter(arg => !arg.startsWith('--'));
const PHOTO_MAX = 1600;

if (!wanted.length) {
  console.error('Name the reports to include: npm run showcase -- <report id> [more ids]');
  process.exit(1);
}

async function get(requestPath, as = 'json') {
  const response = await fetch(server + requestPath);
  if (!response.ok) return null;
  return as === 'json' ? response.json() : Buffer.from(await response.arrayBuffer());
}

// Which saved file answers each server path the app asks for.
const index = {};
async function saveJson(requestPath, value) {
  const file = `api/${requestPath.replace(/^\/api\//, '').replace(/[^A-Za-z0-9._-]+/g, '_')}.json`;
  if (Object.values(index).includes(file)) throw new Error(`Two requests map to ${file}`);
  await mkdir(path.dirname(path.join(snapshot, file)), { recursive: true });
  await writeFile(path.join(snapshot, file), JSON.stringify(value));
  index[requestPath] = file;
}

const scratch = path.join(os.tmpdir(), `trace-showcase-${process.pid}`);
async function saveImage(requestPath, file, maxSide) {
  const bytes = await get(requestPath, 'bytes');
  if (!bytes) { console.warn(`  skipped ${requestPath} (not found)`); return; }
  await mkdir(scratch, { recursive: true });
  const original = path.join(scratch, 'original');
  await writeFile(original, bytes);
  const destination = path.join(snapshot, file);
  await mkdir(path.dirname(destination), { recursive: true });
  const result = spawnSync(pythonExecutable(), [path.join(root, 'scripts/showcase/clean_image.py'), original, destination, String(maxSide)], { encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`Could not clean ${requestPath}: ${result.stderr}`);
  index[requestPath] = file;
  console.log(`  ${file} ${result.stdout.trim()}`);
}

const state = await get('/api/state');
if (!state) throw new Error(`Trace isn't answering at ${server}. Start it first (npm start).`);
const records = wanted.map(prefix => {
  const matches = state.records.filter(record => record.id.startsWith(prefix));
  if (matches.length !== 1) throw new Error(`"${prefix}" matches ${matches.length} reports; give more of the id.`);
  return matches[0];
});

console.log('Building the app in showcase mode…');
const build = spawnSync(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'build', '--base', base, '--outDir', out, '--emptyOutDir'], { cwd: root, stdio: 'inherit', env: { ...process.env, VITE_TRACE_SHOWCASE: '1' } });
if (build.status !== 0) process.exit(build.status ?? 1);
await rm(snapshot, { recursive: true, force: true });

console.log(`Saving ${records.length} reports…`);
// Only what the screens read: the reports and the learning profile, nothing about this computer.
await saveJson('/api/state', { profile: state.profile, records });
const recognition = await get('/api/recognition');
await saveJson('/api/recognition', { cloudAnalysis: !!recognition?.cloudAnalysis });
for (const record of records) {
  console.log(`- ${record.title} (${record.id.slice(0, 8)})`);
  for (const part of ['illustration', 'sensors', 'components', 'techniques', 'knowledge']) {
    const requestPath = `/api/records/${record.id}/${part}`;
    const value = await get(requestPath);
    if (!value) continue;
    // A drawing still being outlined would keep the page polling; the showcase only ever has the finished one.
    if (part === 'illustration') delete value.locating;
    await saveJson(requestPath, value);
    if (part === 'illustration' && value.status === 'ready') await saveImage(`/api/illustrations/${value.file}`, `illustrations/${value.file}`, 0);
  }
  for (const asset of record.assets) {
    if (asset.type.startsWith('image/')) await saveImage(`/api/files/${asset.id}`, `files/${asset.id}.jpg`, PHOTO_MAX);
    else console.warn(`  left out ${asset.type} file ${asset.id} (only photos go in the showcase)`);
  }
  const reference = record.artwork?.localImage;
  if (reference?.startsWith('/')) await saveImage(reference, `references/${path.basename(reference).replace(/\.\w+$/, '')}.jpg`, PHOTO_MAX);
}
await writeFile(path.join(snapshot, 'index.json'), JSON.stringify(index, null, 1));
// GitHub Pages serves the files as they are, without Jekyll.
await writeFile(path.join(out, '.nojekyll'), '');
await rm(scratch, { recursive: true, force: true });

async function size(folder) {
  let total = 0;
  for (const entry of await readdir(folder, { withFileTypes: true, recursive: true })) if (entry.isFile()) total += (await stat(path.join(entry.parentPath, entry.name))).size;
  return total;
}
console.log(`Done: ${Object.keys(index).length} saved responses, ${(await size(out) / 1048576).toFixed(1)} MB in ${path.relative(root, out)}`);
