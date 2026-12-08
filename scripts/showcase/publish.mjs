// Publishes a built site to the gh-pages branch that GitHub Pages serves: the full app (dist/pages, made by
// `npm run pages`) or the read-only showcase (dist/showcase, made by `npm run showcase`).
// The branch holds only the built site, replaced on every publish, in one commit with this folder's git identity.
// Usage: npm run pages:publish   or   npm run showcase:publish
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const which = process.argv.includes('--showcase') ? 'showcase' : 'pages';
const site = path.join(root, `dist/${which}`);
if (!existsSync(path.join(site, which === 'showcase' ? 'snapshot/index.json' : 'index.html'))) {
  console.error(which === 'showcase' ? 'Build the showcase first: npm run showcase -- <report ids>' : 'Build the app first: npm run pages');
  process.exit(1);
}
const git = (args, cwd = root) => execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }).trim();
const remote = git(['remote', 'get-url', 'origin']);
const name = git(['config', 'user.name']);
const email = git(['config', 'user.email']);
if (!email.endsWith('@users.noreply.github.com')) {
  console.error(`The commit would carry ${email}. Set this folder's git user.email to your GitHub no-reply address first.`);
  process.exit(1);
}

const work = mkdtempSync(path.join(os.tmpdir(), 'trace-pages-'));
try {
  cpSync(site, work, { recursive: true });
  git(['init', '-q', '-b', 'gh-pages'], work);
  git(['add', '-A'], work);
  git(['-c', `user.name=${name}`, '-c', `user.email=${email}`, 'commit', '-q', '-m', `${which === 'showcase' ? 'Showcase' : 'App'} build from ${git(['rev-parse', '--short', 'HEAD'])}`], work);
  git(['push', '-q', '--force', remote, 'gh-pages'], work);
  console.log(`Published to the gh-pages branch of ${remote}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
