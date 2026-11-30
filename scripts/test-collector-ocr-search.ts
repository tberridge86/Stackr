import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as navigation from '../lib/scanNavigationSerialization';
import type * as OcrSearch from '../lib/collectorOcrSearch';

const module = { exports: {} as typeof OcrSearch };
const dependencies: Record<string, unknown> = {
  './cardSearch': { searchLocalPokemonCards: () => { throw new Error('Test must inject the catalogue transport.'); } },
  './scanNavigationSerialization': navigation,
};
runInNewContext(ts.transpileModule(readFileSync('lib/collectorOcrSearch.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { module, exports: module.exports, AbortController, setTimeout, clearTimeout,
  require: (name: string) => { assert.ok(name in dependencies, `Unexpected OCR dependency ${name}`); return dependencies[name]; },
});
const { searchCollectorOcrCandidates, buildCollectorOcrQueryPlan, COLLECTOR_OCR_PROVIDER } = module.exports;
const regions = [
  { role: 'name' as const, text: 'BASIC Charizard ex HP 330' },
  { role: 'collector-number' as const, text: '199/165' },
  { role: 'set-code' as const, text: 'MEW' },
];
function card(id: string, language = 'en', number = '199', name = 'Charizard ex', total = 165) {
  return { id, language, number, name, set_id: 'canonical-set', set_name: '151',
    raw_data: { stackr: { canonical: true, cardId: id, defaultVariantId: `${id}-normal`,
      variants: [{ variantId: `${id}-normal`, variantCode: 'normal' }, { variantId: `${id}-holo`, variantCode: 'holo' }] }, set: { printedTotal: total } } };
}
async function run() {
  const plan = buildCollectorOcrQueryPlan(regions);
  assert.equal(plan.queries.join('|'), 'MEW 199/165|Charizard ex 199/165|Charizard ex');
  const calls: { query: string; language: string; limit: number }[] = [];
  const exact = card('exact');
  const result = await searchCollectorOcrCandidates(regions, 'en', { search: async (query, options) => {
    calls.push({ query, language: options.language, limit: options.limit });
    return [card('wrong-language', 'ja'), card('wrong-print', 'en', '198'), { ...card('legacy'), raw_data: {} }, exact];
  } });
  assert.equal(result.cards.map((entry) => entry.id).join(','), 'exact', 'same-name cross-language, wrong printing and noncanonical rows are excluded');
  assert.equal(calls.length, 3);
  assert.ok(calls.every((entry) => entry.language === 'en' && entry.limit === 30));
  assert.equal(result.status, 'review_required');
  assert.equal(result.reviewRequired, true);
  assert.equal(result.cards[0].scan_provider, COLLECTOR_OCR_PROVIDER);
  assert.equal(result.cards[0].scan_confidence, null, 'OCR rank is not a calibrated confidence');
  assert.equal(result.cards[0].scan_visual_similarity, null);
  assert.equal(result.cards[0].scan_final_score, null);
  assert.equal(result.cards[0].raw_data.stackr.cardId, exact.raw_data.stackr.cardId, 'canonical identities survive review navigation');
  assert.equal(result.cards[0].raw_data.stackr.variants, exact.raw_data.stackr.variants);
  assert.equal('editionHint' in result.cards[0], false, 'catalogue defaults never become a detected edition');
  assert.equal('grade' in result.cards[0], false);
  assert.equal('condition' in result.cards[0], false);

  const chinese = await searchCollectorOcrCandidates(regions, 'zh-tw', { search: async (_query, options) => {
    assert.equal(options.language, 'zh-tw');
    return [card('simplified', 'zh-cn'), card('unknown-chinese', 'zh'), card('traditional', 'zh-hant')];
  } });
  assert.equal(chinese.cards.map((entry) => entry.id).join(','), 'traditional', 'shared Chinese OCR script must not merge Taiwan and Simplified Chinese identities');
  assert.equal(chinese.cards[0].language, 'zh-tw', 'accepted aliases become canonical codes before result-screen normalization');
  assert.equal(chinese.cards[0].raw_data.language, 'zh-tw');

  const prefixRegions = [{ role: 'name' as const, text: 'Mew' }, { role: 'collector-number' as const, text: 'TG19/TG30' }];
  const prefixed = await searchCollectorOcrCandidates(prefixRegions, 'en', { search: async () => [
    { ...card('prefix', 'en', 'TG19', 'Mew'), raw_data: { ...card('prefix').raw_data, set: {} } },
    { ...card('plain', 'en', '19', 'Mew'), raw_data: { ...card('plain').raw_data, set: {} } },
  ] });
  assert.equal(prefixed.cards.map((entry) => entry.id).join(','), 'prefix');

  // Reproduce a live API response that promotes number-only matches over a
  // supplied name. All totals deliberately match so only the name guard wins.
  const giratinaRegions = [{ role: 'name' as const, text: 'BASIC Giratina V HP 220' },
    { role: 'collector-number' as const, text: '186/196' }];
  const unrelated = [card('crustle', 'en', '186', 'Crustle', 196),
    card('aurora', 'en', '186', 'Aurora Energy', 196), card('medicham', 'en', '186', 'Medicham V', 196)];
  const wrongNames = await searchCollectorOcrCandidates(giratinaRegions, 'en', { search: async () => unrelated });
  assert.equal(wrongNames.status, 'no_candidates');
  assert.equal(wrongNames.cards.length, 0, 'unrelated number-186 cards cannot survive a clear Giratina V name');
  const correctName = await searchCollectorOcrCandidates(giratinaRegions, 'en', { search: async () => [
    ...unrelated, card('giratina-v', 'en', '186', 'Giratina V', 196),
    card('giratina-vstar', 'en', '186', 'Giratina VSTAR', 196),
  ] });
  assert.equal(correctName.cards.map(entry => entry.id).join(','), 'giratina-v', 'a captured card-class suffix cannot match a conflicting class');
  const withoutClass = await searchCollectorOcrCandidates([
    { role: 'name', text: 'Giratina' }, { role: 'collector-number', text: '186/196' },
  ], 'en', { search: async () => [...unrelated, card('giratina-v', 'en', '186', 'Giratina V', 196)] });
  assert.equal(withoutClass.cards.map(entry => entry.id).join(','), 'giratina-v', 'an omitted trailing class can remain a review candidate, never an accepted identity');
  assert.equal(withoutClass.cards[0].scan_confidence, null);

  for (const [scanned, candidate] of [['Ｇｉｒａｔｉｎａ　Ｖ', 'Giratina V'],
    ['Farfetch’d', "Farfetch'd"], ['Mr Mime', 'Mr. Mime'], ['Ho–Oh', 'Ho-Oh'], ['Flabe\u0301be\u0301', 'Flabébé']]) {
    const typography = await searchCollectorOcrCandidates([{ role: 'name', text: scanned }], 'en', {
      search: async () => [card('typography', 'en', '199', candidate)],
    });
    assert.equal(typography.cards.map(entry => entry.id).join(','), 'typography', `Unicode and punctuation typography remains usable: ${scanned}`);
  }

  for (const [language, nativeName, field] of [
    ['ja', 'ギラティナV', 'original_name'], ['zh-cn', '骑拉帝纳V', 'local_name'],
    ['zh-tw', '騎拉帝納V', 'name'], ['ko', '기라티나V', 'local_name'],
  ] as const) {
    const local = card(`local-${language}`, language, '186', 'Giratina V', 196);
    const native = { ...local, raw_data: { ...local.raw_data, [field]: nativeName, english_display_name: 'Giratina V' } };
    const localized = await searchCollectorOcrCandidates([
      { role: 'name', text: nativeName.normalize('NFD') }, { role: 'collector-number', text: '186/196' },
    ], language, { search: async () => [
      native, card('english-proxy', 'en', '186', nativeName, 196),
      card('unrelated-local', language, '186', 'Medicham V', 196),
    ] });
    assert.equal(localized.cards.map(entry => entry.id).join(','), local.id, `${language} uses its own canonical native identity, including normalized combining characters`);
    assert.equal(localized.cards[0].language, language);
  }

  for (const [scanned, candidate] of [['Mew', 'Mewtwo'], ['Calyr', 'Calyrex'], ['G', 'Giratina V'], ['V', 'Giratina V'],
    ['G1ratlna V', 'Giratina V'], ['Nidoran♀', 'Nidoran♂'], ['キャラドス', 'ギャラドス']]) {
    const uncertain = await searchCollectorOcrCandidates([
      { role: 'name', text: scanned }, { role: 'collector-number', text: '186/196' },
    ], 'en', { search: async () => [card('unrelated-or-uncertain', 'en', '186', candidate, 196)] });
    assert.equal(uncertain.status, 'no_candidates', `uncertain or contradictory name evidence needs manual recovery: ${scanned}`);
    assert.equal(uncertain.cards.length, 0);
  }
  const numberOnly = await searchCollectorOcrCandidates([{ role: 'collector-number', text: '186/196' }], 'en', {
    search: async () => unrelated,
  });
  assert.equal(numberOnly.status, 'review_required');
  assert.equal(numberOnly.cards.length, 3, 'without captured name evidence, number candidates remain available for explicit review');
  assert.ok(numberOnly.cards.every(entry => entry.scan_confidence === null));

  const deadline = await searchCollectorOcrCandidates(regions, 'en', { deadlineMs: 15, search: () => new Promise(() => {}) });
  assert.equal(deadline.status, 'timed_out', 'an uncooperative transport cannot keep the screen waiting');
  assert.equal(deadline.queryCount, 1);
  const partial = await searchCollectorOcrCandidates(regions, 'en', { deadlineMs: 15, search: (_query, options) => {
    options.onCanonicalResults([card('facts-before-assets')]);
    return new Promise(() => {});
  } });
  assert.equal(partial.status, 'review_required');
  assert.equal(partial.partial, true);
  assert.equal(partial.cards[0].id, 'facts-before-assets', 'completed canonical facts remain usable if optional enrichment stalls');

  const controller = new AbortController();
  let oldOptions: { signal: AbortSignal; onCanonicalResults: (rows: any[]) => void } | undefined;
  const pending = searchCollectorOcrCandidates(regions, 'en', { signal: controller.signal, search: (_query, options) => {
    oldOptions = options;
    return new Promise(() => {});
  } });
  controller.abort();
  await assert.rejects(pending, (error: any) => error.name === 'AbortError');
  assert.equal(oldOptions!.signal.aborted, true);
  oldOptions!.onCanonicalResults([card('late-old-capture')]);
  const next = await searchCollectorOcrCandidates(regions, 'en', { search: async () => [card('new-capture')] });
  assert.equal(next.cards.map((entry) => entry.id).join(','), 'new-capture', 'a cancelled capture cannot seed the next result');

  const unavailable = await searchCollectorOcrCandidates(regions, 'en', { search: async () => { throw new Error('Application not found'); } });
  assert.equal(unavailable.status, 'unavailable');
  assert.equal(unavailable.cards.length, 0, 'an unavailable API never yields fixture or inferred cards');
  assert.equal(unavailable.queryCount, 3);
  const noText = await searchCollectorOcrCandidates([], 'en', { search: async () => { throw new Error('Must not search empty text'); } });
  assert.equal(noText.status, 'no_text');
  assert.equal(noText.queryCount, 0);
  console.log('Collector OCR search: canonical language/printing/name, Unicode typography, conservative uncertain-name rejection, review-only evidence, request budget, deadline and cancellation checks passed.');
}
void run().catch((error) => { console.error(error); process.exitCode = 1; });
