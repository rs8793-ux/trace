// Component and process library: from what is visible on a product (or an installation's hardware)
// and what the student says it does, rank the parts and processes that could make it.
// Runs on the shared engine in profile-library.mjs.
import path from 'node:path';
import { z } from 'zod';
import { ROOT } from './store.mjs';
import { createLibrary, studentText } from './profile-library.mjs';

export const componentShapes = ['shell', 'panel', 'board', 'block', 'cylinder', 'disc', 'ring', 'strip', 'clip', 'tube', 'frame', 'projector'];
const components = createLibrary({
  file: path.join(ROOT, 'data', 'component-profiles.json'), table: 'component', cuesKey: 'cues', itemsKey: 'components',
  // look = visible on the object; context = what it does (vibrates, charges, plays sound).
  // Hidden parts (a battery, a motor) are known only from what the object does, so both kinds count equally.
  kinds: ['look', 'context'], primaryKind: 'look', primaryWeight: 1, needPrimaryHit: false,
  itemFields: { domain: z.enum(['housing', 'structure', 'finish', 'prototype', 'electronics', 'power', 'input', 'output', 'joining', 'furniture']), shape: z.enum(componentShapes), aka: z.array(z.string().max(60)).max(6), role: z.string().min(10).max(400), looksLike: z.string().min(10).max(600), process: z.string().min(10).max(600), tryIt: z.string().min(10).max(600) },
});

export const componentSchema = components.schema;
export const importComponents = options => components.importLibrary(options);
export const componentLibrary = () => components.library();
export const extractComponentCues = texts => components.extract(texts);
export const matchComponents = (cueIds, options) => components.match(cueIds, options);

const hardwareDomains = new Set(['product_design', 'interaction_design']);
export function componentsForRecord(record, { limit = 3 } = {}) {
  if (!hardwareDomains.has(record.analysis?.semanticDomain)) return { cues: [], candidates: [], described: false };
  const fromWords = extractComponentCues(studentText(record));
  const fromModel = record.analysis?.productCues || [];
  return { ...matchComponents([...fromWords, ...fromModel], { limit }), described: fromWords.length + fromModel.length > 0 };
}
