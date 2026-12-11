// Builds Trace for GitHub Pages (served at https://rs8793-ux.github.io/trace/) and publishes it
// to the gh-pages branch. Pages has no backend, so the app runs on its built-in offline fallback
// (src/api.ts): every visitor gets the 3 seeded installations, and changes last until they reload.
// The branch holds only the built site, replaced on every publish, committed with this folder's git identity.
// Usage: npm run deploy:pages
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'dist-pages');
const git = (args, cwd = root) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }).trim();

const name = git(['config', 'user.name']);
const email = git(['config', 'user.email']);
if (!email.endsWith('@users.noreply.github.com')) {
  console.error(`The commit would carry ${email}. Set this folder's git user.email to your GitHub no-reply address first.`);
  process.exit(1);
}

execFileSync(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', outDir, '--emptyOutDir'], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, TRACE_BASE: '/trace/' },
});
if (!existsSync(path.join(outDir, 'index.html'))) {
  console.error('The build did not produce dist-pages/index.html.');
  process.exit(1);
}
// Never publish photos uploaded on this machine.
rmSync(path.join(outDir, 'uploads'), { recursive: true, force: true });
writeFileSync(path.join(outDir, '.nojekyll'), '');
// The full Trace (with analysis, Look inside and 3D) runs on Fly.io. When it answers, send visitors there;
// otherwise this static copy keeps working with the 3 samples.
const LIVE = process.env.TRACE_LIVE_URL ?? 'https://trace-rs8793.fly.dev';
if (LIVE) {
  const indexPath = path.join(outDir, 'index.html');
  const go = `<script>(function(){var u=${JSON.stringify(LIVE)};var c=new AbortController();setTimeout(function(){c.abort()},15000);fetch(u+'/api/health',{signal:c.signal}).then(function(r){return r.json()}).then(function(d){if(d&&d.ok)location.replace(u+'/'+location.search)}).catch(function(){})})()</script>`;
  writeFileSync(indexPath, readFileSync(indexPath, 'utf8').replace('</head>', `${go}</head>`));
}

if (process.argv.includes('--build-only')) {
  console.log(`Built ${outDir} (not published).`);
  process.exit(0);
}

const remote = git(['remote', 'get-url', 'origin']);
const work = mkdtempSync(path.join(os.tmpdir(), 'trace-pages-'));
try {
  cpSync(outDir, work, { recursive: true });
  git(['init', '-q', '-b', 'gh-pages'], work);
  git(['add', '-A'], work);
  git(['-c', `user.name=${name}`, '-c', `user.email=${email}`, 'commit', '-q', '-m', `Site build from ${git(['rev-parse', '--short', 'HEAD'])}`], work);
  git(['push', '-q', '--force', remote, 'gh-pages'], work);
  console.log(`Published to the gh-pages branch of ${remote}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
