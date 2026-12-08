// Builds the full Trace app for GitHub Pages into dist/pages. The page talks to the public Trace server,
// which holds the API keys; nothing secret is built into the page.
// Usage: npm run pages [-- --api=https://your-app.fly.dev]   (default: the app named in fly.toml)
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const option = name => process.argv.slice(2).find(arg => arg.startsWith(`--${name}=`))?.split('=').slice(1).join('=');
const app = /^app\s*=\s*"([^"]+)"/m.exec(readFileSync(path.join(root, 'fly.toml'), 'utf8'))?.[1];
const api = (option('api') || (app && `https://${app}.fly.dev`) || '').replace(/\/$/, '');
if (!/^https:\/\//.test(api)) {
  console.error('Give the server address: npm run pages -- --api=https://your-app.fly.dev');
  process.exit(1);
}
const out = path.join(root, 'dist/pages');
console.log(`Building Trace for GitHub Pages, talking to ${api}`);
const build = spawnSync(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'build', '--base', option('base') || '/trace/', '--outDir', out, '--emptyOutDir'],
  { cwd: root, stdio: 'inherit', env: { ...process.env, VITE_TRACE_API: api, VITE_TRACE_SHOWCASE: '' } });
if (build.status !== 0) process.exit(build.status ?? 1);
// GitHub Pages serves the files as they are, without Jekyll.
writeFileSync(path.join(out, '.nojekyll'), '');
console.log('Built dist/pages. Publish it with: npm run pages:publish');
