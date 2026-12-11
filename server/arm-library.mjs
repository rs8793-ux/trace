// Trace's robot-arm reference library (data/libraries/robot-arm-references.json).
//
// A teardown of a robot arm is checked against real, sourced designs instead of the model's memory:
// 1. referenceText() gives the drafting and reviewing calls the published designs (open-source arms
//    with their BOMs, industrial arms with their datasheet facts) and the standard-part tables.
// 2. checkBuildList() then checks the finished list on its own, with no model involved: the design it
//    names exists in the library, every bearing number has the size the catalogue gives, every
//    stepper model has the stated torque, and part numbers outside the library are flagged.

import fs from 'node:fs';

const ARM_WORDS = /\b(robot(?:ic)?[\s-]?arms?|manipulator|cobot|six[\s-]axis|6[\s-]axis|[456][\s-]?dof|kuka|universal robots|ur[0-9]{1,2}e?\b|abb irb|fanuc|industrial robot|robot)\b/i;

export function loadArmLibrary(file) {
  try {
    const lib = JSON.parse(fs.readFileSync(file, 'utf8'));
    return {
      designs: Array.isArray(lib.designs) ? lib.designs : [],
      parts: lib.standardParts || {},
      reviewedAt: lib.reviewedAt || '',
    };
  } catch {
    return { designs: [], parts: {}, reviewedAt: '' };
  }
}

/** Whether a component (by its name, role and the work's title) is a robot arm or part of one. */
export function isArmLike(...texts) {
  return ARM_WORDS.test(texts.filter(Boolean).join(' '));
}

const num = v => (v === null || v === undefined || v === '' ? null : Number(v));
const fmt = v => (v === null || v === undefined || v === '' ? '?' : String(v));

function designLine(d) {
  const head = `${d.name} (${d.kind === 'industrial' ? `industrial, ${d.maker}` : `open source, ${d.maker}${d.license ? `, ${d.license}` : ''}`}): ${fmt(d.dof)} axes, reach ${fmt(d.reachMm)} mm, payload ${fmt(d.payloadKg)} kg${d.repeatabilityMm ? `, repeatability ±${d.repeatabilityMm} mm` : ''}${d.weightKg ? `, ${d.weightKg} kg` : ''}.`;
  const joints = (d.joints || [])
    .map(j => {
      const bits = [j.motor, j.reduction && `${j.reduction}${j.ratio ? ` ${j.ratio}:1` : ''}`, j.feedback, j.bearings].filter(Boolean);
      return bits.length ? `  ${j.axis} ${j.name || ''}: ${bits.join('; ')}` : '';
    })
    .filter(Boolean);
  const e = d.electronics || {};
  const elec = [e.controller, e.drivers, e.power, e.software].filter(Boolean).join('; ');
  const bom = (d.bom || [])
    .slice(0, 30)
    .map(b => `  ${b.qty ? `${b.qty} × ` : ''}${b.name}${b.partNumber ? ` [${b.partNumber}]` : ''}${b.spec ? `: ${b.spec}` : ''}`);
  const src = (d.sources || []).slice(0, 3).map(s => s.url).join(' ');
  return [
    head,
    ...(joints.length ? ['  Joints:', ...joints] : []),
    ...(elec ? [`  Electronics: ${elec}`] : []),
    ...(bom.length ? ['  Published parts:', ...bom] : []),
    ...(d.notes ? [`  Note: ${d.notes}`] : []),
    ...((d.unverified || []).length ? [`  No source confirms (say "likely" or leave out): ${d.unverified.join('; ')}`] : []),
    `  Sources: ${src}`,
  ].join('\n');
}

/** The library as text for the drafting and reviewing calls. Empty when the library is empty. */
export function referenceText(lib) {
  if (!lib.designs.length) return '';
  const p = lib.parts;
  const bearings = (p.bearings || []).map(b => `${b.number} ${b.d}×${b.D}×${b.B}`).join(', ');
  const steppers = (p.steppers || [])
    .filter(s => s.holdingTorqueNm)
    .map(s => `${s.model} (${s.frame}, ${fmt(s.bodyLengthMm)} mm body, ${s.holdingTorqueNm} N·m, ${fmt(s.ratedCurrentA)} A)`)
    .join('; ');
  const drivers = (p.drivers || []).map(d => `${d.name} (${d.maxCurrentA} A, ${d.voltageV} V)`).join('; ');
  return `Trace's reference library of robot arms (checked against the sources listed, ${lib.reviewedAt}). Use it as follows:
- build.basedOn must be one of the open-source designs below by its exact name, or empty. Never name a design that is not in this list.
- When the build is based on a design, take its joints, reductions, motors, bearings and electronics from that design's published parts, scaled only where build.goal says so.
- For "real": if the installation clearly uses one of the industrial arms below (its shape, size and colour match), describe that arm's published facts; otherwise say what is likely and do not name a model.
- Prefer part numbers from these designs and from the standard parts below. Give a bearing's size exactly as listed here.

${lib.designs.map(designLine).join('\n\n')}

Standard parts (catalogue values):
Bearings d×D×B mm: ${bearings || 'none'}
Steppers: ${steppers || 'none'}
Drivers: ${drivers || 'none'}`;
}

const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');

/** The library design a build names in basedOn, or null. */
export function findDesign(lib, basedOn) {
  const want = norm(basedOn);
  if (!want) return null;
  return lib.designs.filter(d => d.kind === 'open_source').find(d => {
    const names = [d.name, d.id, ...(d.aliases || [])].map(norm).filter(n => n.length >= 3);
    return names.some(n => want.includes(n));
  }) || null;
}

const BEARING_RE = /\b(160[0-9]{2}|6[0-9]{2,4}|[56][0-9]{2})(?:[-\s]?(?:2RS1?|2RSH|2Z|ZZ|RS|Z))?\b/g;
const DIMS_RE = /(\d+(?:\.\d+)?)\s*[×x]\s*(\d+(?:\.\d+)?)\s*[×x]\s*(\d+(?:\.\d+)?)/;
const STEPPER_RE = /\b((?:1[47]|23|34)HS\d{2}-\d{3,4}[A-Z0-9]*(?:-[A-Z0-9]+)*)\b/gi;
const TORQUE_RE = /(\d+(?:\.\d+)?)\s*N\s*[·.]?\s*m/i;

/**
 * Checks a build list against the library without any model: returns check lines in the same shape
 * as the engineer's checks ({ text, ok }) plus the design it is based on (with its source) if any.
 */
export function checkBuildList(lib, data) {
  const checks = [];
  if (!lib.designs.length) return { checks, design: null };
  const pieces = Array.isArray(data?.parts) ? data.parts : [];
  const basedOn = String(data?.build?.basedOn || '').trim();

  // 1. The design it names is a real, sourced one.
  const design = findDesign(lib, basedOn);
  if (basedOn && !design) {
    checks.push({ text: `Based on "${basedOn}": not in Trace's reference library, so it could not be checked. Find its published parts list before you follow it.`, ok: false });
  } else if (design) {
    const src = design.sources?.[0]?.url;
    checks.push({ text: `Based on ${design.name}: matches Trace's reference library${src ? ` (${src})` : ''}.`, ok: true });
  }

  // Part numbers the named design itself publishes count as checked against its parts list.
  const published = new Set(
    (design?.bom || []).flatMap(b => String(b.partNumber || '').toUpperCase().match(/[A-Z0-9][A-Z0-9-]{2,}/g) || []),
  );
  const fromDesign = new Set();
  const bare = id => id.toUpperCase().replace(/[-\s]?(2RS1?|2RSH|2Z|ZZ|RS|Z)$/, '');
  const inDesign = id => [...published].some(n => bare(n) === bare(id));

  // 2. Bearings: number and size agree with the catalogue.
  const table = new Map((lib.parts.bearings || []).map(b => [String(b.number), b]));
  const okBearings = new Set();
  const unknownBearings = new Set();
  for (const p of pieces) {
    const text = `${p.product || ''} ${p.fit || ''}`;
    if (!/bearing|2RS|ZZ|2Z/i.test(text)) continue;
    for (const m of text.matchAll(BEARING_RE)) {
      const id = m[1];
      const near = text.slice(m.index, m.index + 60);
      const suffixed = /^[0-9]+[-\s]?(2RS|2Z|ZZ|RS|Z)/i.test(near);
      if (!suffixed && !/bearing/i.test(text.slice(Math.max(0, m.index - 30), m.index + 40))) continue;
      const ref = table.get(id);
      if (!ref && inDesign(id)) {
        fromDesign.add(id);
        continue;
      }
      if (!ref) {
        unknownBearings.add(id);
        continue;
      }
      const dims = near.match(DIMS_RE);
      if (dims) {
        const got = dims.slice(1, 4).map(Number);
        const want = [ref.d, ref.D, ref.B].map(Number);
        if (got.some((v, i) => Math.abs(v - want[i]) > 0.01)) {
          checks.push({ text: `${p.name}: bearing ${id} is ${want.join(' × ')} mm in the catalogue, not ${got.join(' × ')} mm as listed.`, ok: false });
          continue;
        }
      }
      okBearings.add(id);
    }
  }
  if (okBearings.size) checks.push({ text: `Bearings ${[...okBearings].join(', ')}: sizes match the catalogue.`, ok: true });
  if (unknownBearings.size) checks.push({ text: `Bearings ${[...unknownBearings].join(', ')}: not in Trace's catalogue table. Check the size before you order.`, ok: false });

  // 3. Stepper models: stated torque agrees with the maker's figure.
  const steppers = new Map((lib.parts.steppers || []).map(s => [String(s.model).toUpperCase(), s]));
  const okSteppers = new Set();
  const unknownSteppers = new Set();
  for (const p of pieces) {
    const text = String(p.product || '');
    for (const m of text.matchAll(STEPPER_RE)) {
      const model = m[1].toUpperCase();
      const ref = steppers.get(model);
      if (!ref && inDesign(model)) {
        fromDesign.add(model);
        continue;
      }
      if (!ref) {
        unknownSteppers.add(model);
        continue;
      }
      const window = text.slice(Math.max(0, m.index - 80), m.index + 80);
      const t = window.match(TORQUE_RE);
      const want = num(ref.holdingTorqueNm);
      if (t && want && Math.abs(Number(t[1]) - want) / want > 0.1) {
        checks.push({ text: `${p.name}: ${ref.model} holds ${want} N·m by the maker's sheet, not ${t[1]} N·m as listed. Redo the torque check with ${want} N·m.`, ok: false });
        continue;
      }
      okSteppers.add(ref.model);
    }
  }
  if (okSteppers.size) checks.push({ text: `Motors ${[...okSteppers].join(', ')}: torque matches the maker's sheet.`, ok: true });
  if (unknownSteppers.size) checks.push({ text: `Motors ${[...unknownSteppers].join(', ')}: not in Trace's catalogue table. Check torque and current on the maker's sheet.`, ok: false });

  if (fromDesign.size) checks.push({ text: `${[...fromDesign].join(', ')}: as listed in ${design.name}'s published parts list.`, ok: true });

  return { checks, design };
}
