import { retrieveForRecord } from './knowledge.mjs';

export const localAnalysisNotice = 'Local image matching and OCR can link a known collection image or read a label. They do not interpret an unfamiliar artwork, identify its sensors or fonts, or establish the artist’s intent. A configured vision model is needed for visual understanding.';

// Pixel statistics describe the photograph, including its wall and frame. They are not a study of the artwork.
export function correctLocalReport(record) {
  if (/(^|\b)(openai|anthropic|model)\+local\+knowledge$/.test(record.analysis?.engine || '')) return record;
  const analysis = record.analysis || { engine: 'local', status: record.artwork ? 'needs_confirmation' : 'unidentified' };
  const obsolete = new Set(['summary', 'visual', 'learning', 'exercise']);
  const sections = record.sections.filter(section => !obsolete.has(section.id) && section.id !== 'analysis-status' && !(section.id === 'followup' && !section.sourceUrl && /A learning suggestion based|依据你的问题组织/.test(section.reason || '')));
  sections.unshift({ id: 'analysis-status', title: 'What has been checked', body: record.artwork ? 'A collection record is linked. Confirm the photographed work’s identity below. Its technique and making process have not been visually interpreted; learning references remain general guidance.' : 'Your photo is saved. The work’s identity, technique and equipment have not been established. Add a label or a specific question to find relevant learning references.', evidence: 'inferred', sourceUrl: '', reason: localAnalysisNotice });
  const questions = !record.artwork ? record.questions.map(question => question.id === 'focus' ? { ...question, options: ['Technique & materials', 'Sensors & interaction', 'Color & typography', 'I’ll describe it'] } : question) : record.questions;
  return { ...record, sections, questions, annotations: record.annotations.filter(annotation => annotation.evidence === 'user_provided'), analysis: { ...analysis, semanticStatus: analysis.semanticStatus === 'failed' ? 'failed' : 'not_configured', capabilities: (analysis.capabilities || []).filter(value => value !== 'pixel_observations') } };
}

export function recordKnowledge(record, { query = '', limit = 6 } = {}) {
  // Only a question asked right now counts as one; older text is already in the notes.
  const result = retrieveForRecord(record, { query, limit });
  const context = result.context || [];
  return { ...result, items: result.items.map(entry => ({ ...entry, retrievalReason: entry.retrievalReason || ((entry.matchedTerms || []).length ? `Relevant terms: ${entry.matchedTerms.join(', ')}` : 'Related to the supplied record context.') })), retrieval: { query: result.query || query, evidence: context.map(item => `${item.kind}: ${item.text}`), scope: 'reference_only', reason: result.notice || 'These are general learning references, not proof of how this work was made.' } };
}

export function attachKnowledge(record, query = '') {
  const result = recordKnowledge(record, { query });
  return { ...record, knowledge: { entryIds: result.items.map(entry => entry.id), query: query.slice(0, 1500), retrievedAt: new Date().toISOString(), scope: 'reference_only' } };
}

export function knowledgeReply(record, query) {
  const result = recordKnowledge(record, { query, limit: 3 });
  if (!result.items.length) return { id: 'followup', title: 'A source is still needed', body: 'No sufficiently relevant entry was found in the current knowledge library. Add a label, a visible detail or a more specific question. The work’s tools, technique, typeface and design intent remain unconfirmed.', evidence: 'inferred', sourceUrl: '', reason: 'The knowledge library did not supply a relevant reference for this question.' };
  const entry = result.items[0];
  return { id: 'followup', title: entry.title, body: [entry.summary, ...entry.principles.slice(0, 3), entry.exercise && `Try this: ${entry.exercise}`, ...entry.cannotConclude.slice(0, 2).map(limit => `Limit: ${limit}`)].filter(Boolean).join('\n\n'), evidence: 'inferred', sourceUrl: entry.source.url, reason: `Retrieved from the local learning knowledge library for your question: “${query.slice(0, 200)}”. General knowledge is not evidence that this artwork uses the described technique or device. Source: ${entry.source.organization}.` };
}
