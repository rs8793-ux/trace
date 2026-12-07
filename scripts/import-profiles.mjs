// Import a capability library (sensors, techniques or components) into Trace's SQLite database.
// Every source link is checked first; nothing is imported if a link does not open.
// Usage: node scripts/import-profiles.mjs sensors|techniques|components [--skip-link-check] [file.json]
import fs from 'node:fs';
import path from 'node:path';

const [which, ...rest] = process.argv.slice(2);
const libraries = {
  sensors: { file: 'data/sensor-profiles.json', module: '../server/sensors.mjs', schema: 'librarySchema', run: 'importSensors', items: 'sensors' },
  techniques: { file: 'data/technique-profiles.json', module: '../server/techniques.mjs', schema: 'techniqueSchema', run: 'importTechniques', items: 'techniques' },
  components: { file: 'data/component-profiles.json', module: '../server/components.mjs', schema: 'componentSchema', run: 'importComponents', items: 'components' },
};
const chosen = libraries[which];
if (!chosen) { console.error('Choose a library: sensors, techniques or components.'); process.exit(1); }
const mod = await import(chosen.module);
const skipLinks = rest.includes('--skip-link-check');
const file = path.resolve(rest.find(arg => !arg.startsWith('--')) || chosen.file);
const library = mod[chosen.schema].parse(JSON.parse(fs.readFileSync(file, 'utf8')));

if (!skipLinks) {
  const urls = [...new Set(library[chosen.items].map(item => item.source.url))];
  const failed = [];
  await Promise.all(urls.map(async url => {
    try {
      const response = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(20000), headers: { 'user-agent': 'Mozilla/5.0 (Trace source check)' } });
      if (!response.ok) failed.push(`${response.status} ${url}`);
    } catch (error) { failed.push(`${error.name} ${url}`); }
  }));
  if (failed.length) { console.error('These sources did not open, so nothing was imported:\n' + failed.join('\n')); process.exit(1); }
  console.log(`All ${urls.length} source links opened.`);
}
const counts = mod[chosen.run]({ file });
console.log(`Imported ${JSON.stringify(counts)} from ${path.relative(process.cwd(), file)}.`);
