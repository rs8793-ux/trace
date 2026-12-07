// Technique library: from what is visible on a work (and its label), rank the techniques that
// could produce it. Runs on the shared engine in profile-library.mjs.
import path from 'node:path';
import { z } from 'zod';
import { ROOT } from './store.mjs';
import { createLibrary, studentText } from './profile-library.mjs';

const techniques = createLibrary({
  file: path.join(ROOT, 'data', 'technique-profiles.json'), table: 'technique', cuesKey: 'cues', itemsKey: 'techniques',
  // look = visible on the work; context = medium named on the label or by the student.
  kinds: ['look', 'context'], primaryKind: 'look', requirePrimary: true,
  itemFields: { domain: z.enum(['painting', 'printmaking', 'graphic_design', 'sculpture', 'craft']), aka: z.array(z.string().max(60)).max(6), looksLike: z.string().min(10).max(600), process: z.string().min(10).max(600), tryIt: z.string().min(10).max(600) },
});

export const techniqueSchema = techniques.schema;
export const importTechniques = options => techniques.importLibrary(options);
export const techniqueLibrary = () => techniques.library();
export const extractCues = texts => techniques.extract(texts);
export const matchTechniques = (cueIds, options) => techniques.match(cueIds, options);

// Cues from the student's words, the label text, the collection record's medium, and what the model saw.
export function techniquesForRecord(record) {
  // Painting and print techniques mislead on projected or interactive work; those get the sensor library instead.
  if (record.analysis?.semanticDomain === 'interaction_design') return { cues: [], candidates: [], described: false };
  const fromWords = extractCues(studentText(record));
  const fromLabel = extractCues([record.analysis?.ocrText || '', record.artwork?.medium || '', record.artwork?.sourceClassification || '']);
  const fromModel = record.analysis?.visualCues || [];
  const looks = new Set([...fromWords, ...fromModel].filter(id => techniques.library().byCue.get(id)?.kind === 'look'));
  return { ...matchTechniques([...fromWords, ...fromLabel, ...fromModel], { limit: 3 }), described: looks.size > 0 };
}
