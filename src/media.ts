// Video support for "Analyze installation": a clip never leaves the browser. We sample
// evenly spaced frames from it; the analysis reads those frames to follow the
// interaction, and the report keeps one complete frame as its photo.

/** Largest clip accepted. Only sampled frames are uploaded, so this guards decode time, not upload size. */
export const MAX_VIDEO_BYTES = 200 * 1024 * 1024;

/** Frames sampled per clip: enough to follow an interaction, few enough to send in one request. */
export const FRAMES_PER_CLIP = 8;

const VIDEO_EXT = /\.(mp4|m4v|mov|webm)$/i;

export function isVideoFile(file: File): boolean {
  return file.type.startsWith('video/') || (!file.type && VIDEO_EXT.test(file.name));
}

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export interface VideoFrame {
  /** Seconds into the clip. */
  t: number;
  dataUrl: string;
}

export interface SampledVideo {
  frames: VideoFrame[];
  /** Frame shown before analysis picks the most complete one (about a quarter in). */
  posterDataUrl: string;
  /** Seconds, or null when the file does not say. */
  durationSec: number | null;
}

function waitFor(video: HTMLVideoElement, event: 'loadedmetadata' | 'seeked'): Promise<void> {
  return new Promise((resolve, reject) => {
    const ok = () => {
      video.removeEventListener('error', fail);
      resolve();
    };
    const fail = () => {
      video.removeEventListener(event, ok);
      reject(new Error('decode'));
    };
    video.addEventListener(event, ok, { once: true });
    video.addEventListener('error', fail, { once: true });
  });
}

async function seek(video: HTMLVideoElement, t: number) {
  const done = waitFor(video, 'seeked');
  video.currentTime = t;
  await done;
}

/** A photo as one JPEG frame (longest edge at most `maxEdge`), read the same way as a clip's frames. */
export async function imageFileToFrame(file: File, maxEdge = 1600): Promise<VideoFrame> {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no-canvas');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return { t: 0, dataUrl: canvas.toDataURL('image/jpeg', 0.88) };
  } finally {
    bitmap.close();
  }
}

/** Decode evenly spaced frames from a local video URL as JPEG data URLs. */
export async function sampleVideoFrames(url: string, count = FRAMES_PER_CLIP, maxEdge = 1440): Promise<SampledVideo> {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';

  let timer = 0;
  const timeout = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new Error('timeout')), 30000);
  });

  const work = async (): Promise<SampledVideo> => {
    const loaded = waitFor(video, 'loadedmetadata');
    video.src = url;
    await loaded;

    let duration = video.duration;
    if (!Number.isFinite(duration)) {
      // Recorded WebM clips report Infinity until the end has been seeked once.
      await seek(video, 1e7);
      duration = video.duration;
    }
    const known = Number.isFinite(duration) && duration > 0;
    const times = known ? Array.from({ length: count }, (_, i) => ((i + 0.5) / count) * duration) : [0.1];

    const w = video.videoWidth;
    const h = video.videoHeight;
    if (!w || !h) throw new Error('no-frame');
    const scale = Math.min(1, maxEdge / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no-canvas');

    const frames: VideoFrame[] = [];
    for (const t of times) {
      await seek(video, t);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      frames.push({ t: Math.round(t * 10) / 10, dataUrl: canvas.toDataURL('image/jpeg', 0.85) });
    }
    const poster = frames[Math.min(frames.length - 1, Math.floor(frames.length / 4))];
    return { frames, posterDataUrl: poster.dataUrl, durationSec: known ? duration : null };
  };

  try {
    return await Promise.race([work(), timeout]);
  } finally {
    window.clearTimeout(timer);
    video.removeAttribute('src');
    video.load();
  }
}

/**
 * Ref callback for a <video> playing a local clip: when the element leaves the page it
 * drops its source, so the browser stops reading a URL that is about to be revoked.
 */
export function releaseVideoOnUnmount(el: HTMLVideoElement | null) {
  if (!el) return;
  return () => {
    el.pause();
    el.removeAttribute('src');
    el.load();
  };
}

/** "0:07" style timestamp for a position in a clip. */
export function formatClipTime(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
