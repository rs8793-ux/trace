import { test } from 'node:test';
import assert from 'node:assert/strict';
const { cooperItem, kulturpoolItem, gentItem, gentDate, festival, parseCsv } = await import('../scripts/data/import-design-collections.mjs');

const media = (cc0, url) => ({ cc0, type: 'image', preview: { url } });

test('Cooper Hewitt: an image is linked only when its media record is CC0', () => {
  const object = {
    id: 'object-242841', summary: { title: 'DC07 (Vacuum cleaner)' }, date: [{ value: '2002' }], medium: [{ value: 'Metal' }, { value: 'Rubber' }],
    classification: [{ summary: { title: 'appliances & tools' } }], department: [{ summary: { title: 'Product Design and Decorative Arts Department' } }],
    agent: [{ summary: { title: 'James Dyson' }, role: [{ relationship: 'maker', value: 'Designer' }] }, { summary: { title: 'A Donor' }, role: [{ relationship: 'owner' }] }],
    description: [{ type: 'general description', value: 'Upright vacuum cleaner.' }],
    identifier: [{ type: 'accession number', value: '2009-35-1-a/e' }, { type: 'legacy collections online id', value: '18733399' }],
    multimedia: [media(false, 'https://example.org/closed.jpg')],
  };
  const closed = cooperItem(object, 'product_design');
  assert.equal(closed.id, 'cooper-18733399'); // same id as the earlier GitHub sample, so it is updated, not duplicated
  assert.equal(closed.url, 'https://www.si.edu/object/chndm_2009-35-1-a_e');
  assert.equal(closed.artist, 'James Dyson');
  assert.equal(closed.medium, 'Metal, Rubber');
  assert.equal(closed.image, '');
  assert.match(closed.license, /not cleared/);
  const open = cooperItem({ ...object, multimedia: [media(false, 'https://example.org/closed.jpg'), media(true, 'https://example.org/open.jpg')] }, 'product_design');
  assert.equal(open.image, 'https://example.org/open.jpg');
});

test('Kulturpool: public-domain images are linked, restricted ones are not', () => {
  const doc = { identifier: ['290626'], title: ['Nosukaay'], contributor: ['Diane Cescutti'], created: ['2024-01-31'], description: ['An interactive installation.'], isShownAt: 'https://archive.aec.at/prix/290626/', previewImage: 'https://static.example.org/p.webp', dcType: ['Collection'], subject: ['Submission/Category/Prize < Prix'] };
  const options = { prefix: 'ars', source: 'ars_electronica', sourceName: 'Ars Electronica', domain: 'interaction_design' };
  const restricted = kulturpoolItem({ ...doc, edmRightsName: 'CC BY-NC' }, options);
  assert.equal(restricted.id, 'ars-290626');
  assert.equal(restricted.artist, 'Diane Cescutti');
  assert.equal(restricted.image, '');
  assert.match(restricted.license, /CC BY-NC, not linked/);
  assert.equal(kulturpoolItem({ ...doc, edmRightsName: 'Public Domain' }, options).image, 'https://static.example.org/p.webp');
  assert.equal(kulturpoolItem({ ...doc, title: [] }, options), null);
});

test('Design Museum Gent: English title, makers, dates and graphic work sorted apart', () => {
  const object = {
    '@id': 'https://data.designmuseumgent.be/v2/id/object/1987-1105', 'rdfs:label': 'Beeldje van een vis',
    'crm:P1_is_identified_by': [
      { '@type': 'crm:E42_Identifier', 'rdfs:label': '1987-1105', 'crm:P2_has_type': { '@id': 'https://data.designmuseumgent.be/v2/id/type/objectnummer' } },
      { '@type': 'crm:E41_Appellation', 'rdfs:label': 'Figurine of a fish', 'crm:P72_has_language': { '@id': 'http://publications.europa.eu/resource/authority/language/ENG' } },
    ],
    'crm:P108i_was_produced_by': [{ 'crm:P14_carried_out_by': { 'rdfs:label': 'Sabino, Marius-Ernest' }, 'crm:P4_has_time-span': { 'rdfs:label': '1925~/1930~' } }, { 'crm:P14_carried_out_by': { 'rdfs:label': 'onbekend' } }],
    'crm:P2_has_type': [{ 'rdfs:label': 'beeldje' }], 'crm:P45_consists_of': [{ 'rdfs:label': 'glas (materiaal)' }],
  };
  const item = gentItem(object);
  assert.equal(item.id, 'dmg-1987-1105');
  assert.equal(item.title, 'Figurine of a fish');
  assert.deepEqual(item.aliases, ['Beeldje van een vis']);
  assert.equal(item.artist, 'Sabino, Marius-Ernest');
  assert.equal(item.date, 'c. 1925–1930');
  assert.deepEqual(item.domains, ['product_design']);
  assert.deepEqual(gentItem({ ...object, 'crm:P2_has_type': [{ 'rdfs:label': 'affiche' }] }).domains, ['graphic_design']);
  assert.equal(gentDate('1803/1821'), '1803–1821');
  assert.equal(gentDate('1922/1922'), '1922');
});

test('Japan Media Arts Festival awards read in English, with the year', () => {
  assert.deepEqual(festival('第24回メディア芸術祭アート部門優秀賞'), { year: '2020', name: '24th Japan Media Arts Festival, Art Division, Excellence Award' });
  assert.deepEqual(festival('第7回メディア芸術祭アート部門審査委員会推薦作品'), { year: '2003', name: '7th Japan Media Arts Festival, Art Division, Jury Selection' });
  assert.equal(festival('読売アンデパンダン展'), null);
});

test('CSV rows keep quoted commas, quotes and line breaks', () => {
  const rows = parseCsv('id,title,dimensions\n1,"Hello, ""world""","Sheet: 10 in.\nImage: 8 in."\n2,Plain,\n');
  assert.deepEqual(rows, [{ id: '1', title: 'Hello, "world"', dimensions: 'Sheet: 10 in.\nImage: 8 in.' }, { id: '2', title: 'Plain', dimensions: '' }]);
});
