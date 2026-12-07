// Sensor capability library: from how a student describes an interaction, rank the sensor
// families that could produce it. Runs on the shared engine in profile-library.mjs.
import path from 'node:path';
import { z } from 'zod';
import { ROOT } from './store.mjs';
import { createLibrary, studentText } from './profile-library.mjs';

export { studentText };

const sensors = createLibrary({
  file: path.join(ROOT, 'data', 'sensor-profiles.json'), table: 'sensor', cuesKey: 'behaviors', itemsKey: 'sensors',
  // trigger = what sets the work off (touch, approach, outline); condition = circumstances (dark room, stillness, several people).
  kinds: ['trigger', 'condition'], primaryKind: 'trigger', requirePrimary: true,
  itemFields: { examples: z.array(z.string().max(120)).min(1).max(6), detects: z.string().min(10).max(600), range: z.string().max(160), software: z.array(z.string().max(120)).max(8), cost: z.enum(['low', 'medium', 'high']) },
  // "Stops when you stand still" argues against sensors that see still people (unless the software ignores them).
  adjust: (item, id) => id === 'motion_only' && (item.capabilities.responds_when_still || 0) > 0 ? -1 : null,
});

export const librarySchema = sensors.schema;
export function importSensors(options) { const { items, cues } = sensors.importLibrary(options); return { sensors: items, behaviors: cues }; }
export function sensorLibrary() { const { items, cues, byCue } = sensors.library(); return { sensors: items, behaviors: cues, byBehavior: byCue }; }
export const extractBehaviors = texts => {
  const found = sensors.extract(texts);
  // "Still reacts when still" and "only while moving" exclude each other; the specific phrase wins.
  return found.includes('responds_when_still') ? found.filter(id => id !== 'motion_only') : found;
};
export function matchSensors(behaviorIds, options) { const { cues, candidates } = sensors.match(behaviorIds, options); return { behaviors: cues, candidates }; }

export function sensorsForRecord(record) {
  const fromWords = extractBehaviors(studentText(record));
  const fromModel = record.analysis?.interactionBehaviors || [];
  return { ...matchSensors([...fromWords, ...fromModel], { limit: 3 }), described: fromWords.length > 0 || fromModel.length > 0 };
}
