import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import os from 'node:os';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bundledPython = path.join(os.homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3');
export function pythonExecutable() {
  if (process.env.TRACE_PYTHON) return process.env.TRACE_PYTHON;
  const local = path.join(root, '.runtime', 'python', 'bin', 'python3');
  if (existsSync(local)) return local;
  return existsSync(bundledPython) ? bundledPython : 'python3';
}
// The recognition helper needs no keys or tokens, so they are left out of its environment.
const childEnv = () => Object.fromEntries(Object.entries(process.env).filter(([name]) => !/(API_KEY|TOKEN|SECRET|SALT|PASSWORD)/i.test(name)));
export async function analyzeMedia(filePath, {ocr = true} = {}) {
  const image = path.resolve(filePath);
  if (!existsSync(image)) throw new Error('待分析文件不存在。');
  const args = [path.join(root, 'recognition', 'analyze.py'), '--image', image];
  if (!ocr) args.push('--no-ocr');
  return new Promise((resolve, reject) => {
    const child = spawn(pythonExecutable(), args, {
      cwd: root, shell: false,
      env: {...childEnv(), PYTHONDONTWRITEBYTECODE: '1', OMP_NUM_THREADS: '2', PYTHONUNBUFFERED: '1'},
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '', stderr = '', finished = false;
    const finish = (error, value) => {
      if (finished) return;
      finished = true; clearTimeout(timer);
      if (error) reject(error); else resolve(value);
    };
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      finish(new Error('本地识别超过 120 秒，请压缩图片或缩短视频后重试。'));
    }, 120_000);
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      stdout += chunk;
      if (stdout.length > 4 * 1024 * 1024) {
        child.kill('SIGKILL'); finish(new Error('识别结果过长，请只上传作品或展签局部。'));
      }
    });
    child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-6000); });
    child.on('error', error => finish(new Error(`本地识别组件无法启动：${error.message}`)));
    child.on('close', code => {
      if (finished) return;
      let result;
      try { result = JSON.parse(stdout.trim()); }
      catch { const error = new Error('本地识别未返回有效结果，请检查 Python 和识别组件。'); error.diagnostic = stderr; return finish(error); }
      if (code !== 0 || !result.ok) {
        const error = new Error(result.error || '本地识别失败，请重试。');
        error.diagnostic = stderr; return finish(error);
      }
      finish(null, result);
    });
  });
}
