import type { WorkRecord } from './types';

// The site can be served from the root (local server, Vercel) or from a sub-path
// such as GitHub Pages' /trace/. Vite sets BASE_URL from `base` in vite.config.ts.
const BASE = import.meta.env.BASE_URL;

/** Prefix a root-relative URL ('/media/x.png') with the site's base path. */
export function withBase(url: string): string {
  if (BASE === '/' || !url.startsWith('/') || url.startsWith('//') || url.startsWith(BASE)) return url;
  return BASE + url.slice(1);
}

/** Rewrite a work's image URLs so they resolve under the site's base path. */
export function rebaseWork(work: WorkRecord): WorkRecord {
  if (BASE === '/') return work;
  return {
    ...work,
    photoUrl: work.photoUrl && withBase(work.photoUrl),
    plateUrl: work.plateUrl && withBase(work.plateUrl),
    verifiedPlateUrl: work.verifiedPlateUrl && withBase(work.verifiedPlateUrl),
    originalPlateUrl: work.originalPlateUrl && withBase(work.originalPlateUrl),
  };
}
