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
function card(id: string, language = 'en', number = '199') {
  return { id, language, number, name: 'Charizard ex', set_id: 'canonical-set', set_name: '151',
    raw_data: { stackr: { canonical: true, cardId: id, defaultVariantId: `${id}-normal`,
      variants: [{ variantId: `${id}-normal`, variantCode: 'normal' }, { variantId: `${id}-holo`, variantCode: 'holo' }] }, set: { printedTotal: 165 } } };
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
    { ...card('prefix', 'en', 'TG19'), raw_data: { ...card('prefix').raw_data, set: {} } },
    { ...card('plain', 'en', '19'), raw_data: { ...card('plain').raw_data, set: {} } },
  ] });
  assert.equal(prefixed.cards.map((entry) => entry.id).join(','), 'prefix');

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
  console.log('Collector OCR search: canonical language/printing, review-only evidence, request budget, deadline and cancellation checks passed.');
}
void run().catch((error) => { console.error(error); process.exitCode = 1; });
