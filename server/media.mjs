// Image and media helpers that work on macOS (with `sips`) and on Linux servers (with Pillow and ffmpeg).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { pythonExecutable } from '../recognition/engine.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SIPS = '/usr/bin/sips';
const hasSips = fs.existsSync(SIPS);
const tool = path.join(ROOT, 'recognition', 'image_tool.py');
const python = (args) => execFileSync(pythonExecutable(), [tool, ...args], { encoding: 'utf8', timeout: 60_000, env: { PATH: process.env.PATH || '', HOME: os.tmpdir(), PYTHONDONTWRITEBYTECODE: '1' } });

// Width and height in pixels, or null when the file can't be read.
export function imageSize(file) {
  try {
    if (hasSips) {
      const out = execFileSync(SIPS, ['-g', 'pixelWidth', '-g', 'pixelHeight', file], { encoding: 'utf8' });
      const width = Number(/pixelWidth:\s*(\d+)/.exec(out)?.[1]), height = Number(/pixelHeight:\s*(\d+)/.exec(out)?.[1]);
      return width && height ? { width, height } : null;
    }
    const [width, height] = python(['size', file]).trim().split(/\s+/).map(Number);
    return width && height ? { width, height } : null;
  } catch { return null; }
}

// Writes a JPEG of `input` whose long side is at most `side` pixels to `output`.
export function shrinkToJpeg(input, output, side) {
  if (hasSips) execFileSync(SIPS, ['-s', 'format', 'jpeg', '-Z', String(side), input, '--out', output], { stdio: 'ignore' });
  else python(['shrink', input, output, String(side)]);
}

let ffmpeg;
function ffmpegPath() {
  if (ffmpeg !== undefined) return ffmpeg;
  ffmpeg = ['/usr/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/opt/homebrew/bin/ffmpeg'].find(candidate => fs.existsSync(candidate)) || null;
  return ffmpeg;
}

// Removes location, camera and other metadata from an uploaded file in place.
// Photos are re-saved upright by Pillow (HEIC becomes JPEG); video and audio are copied by ffmpeg without metadata.
// Returns the (possibly new) type and extension; throws if a photo can't be cleaned, so it is never stored with its metadata.
export function stripMetadata(file, type) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'trace-clean-'));
  try {
    if (type.startsWith('image/') && type !== 'image/gif') {
      const kind = type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpeg';
      const out = path.join(dir, `${randomUUID()}.${kind === 'jpeg' ? 'jpg' : kind}`);
      python(['clean', file, out, kind]);
      fs.copyFileSync(out, file);
      return kind === 'jpeg' ? { type: 'image/jpeg', ext: '.jpg' } : { type, ext: path.extname(file) };
    }
    if ((type.startsWith('video/') || type.startsWith('audio/')) && ffmpegPath()) {
      const out = path.join(dir, `clean${path.extname(file)}`);
      execFileSync(ffmpegPath(), ['-v', 'error', '-y', '-i', file, '-map', '0', '-map_metadata', '-1', '-map_chapters', '-1', '-c', 'copy', out], { timeout: 120_000 });
      fs.copyFileSync(out, file);
    }
    return { type, ext: path.extname(file) };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
