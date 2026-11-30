import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import ts from 'typescript';
import * as valuation from '../lib/scanValuation';
import type { StackrCard, StackrCardPrice } from '../lib/stackrApiV1';

async function main() {
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const now = Date.parse('2026-11-30T15:00:00Z');
const cardId = '11111111-1111-4111-8111-111111111111';
const setId = '22222222-2222-4222-8222-222222222222';
const normalId = '33333333-3333-4333-8333-333333333333';
const reverseId = '44444444-4444-4444-8444-444444444444';
const canonicalVariants = [
  { variantId: normalId, canonicalId: 'pokemon:en:test:1:normal', variantCode: 'normal', variantLabel: 'Normal', finishCode: 'non_holo', finishLabel: 'Non-holo' },
  { variantId: reverseId, canonicalId: 'pokemon:en:test:1:reverse_holo', variantCode: 'reverse_holo', variantLabel: 'Reverse holo', finishCode: 'reverse_holo', finishLabel: 'Reverse holo' },
];
const scanCard: valuation.ScanValuationCard = { id: cardId, set_id: setId, number: '001', language: 'en',
  raw_data: { language: 'en', stackr: { canonical: true, cardId, variants: canonicalVariants } } };
const identity = valuation.getScanValuationIdentity(scanCard)!;
const selection = { variantId: normalId, condition: 'raw_near_mint' };
assert.ok(identity);
assert.equal(identity.variants.length, 2);
assert.equal(valuation.getScanValuationIdentity({ ...scanCard, language: 'unsupported' }), null);
assert.equal(valuation.getScanValuationIdentity({ ...scanCard, language: 'ja' }), null, 'raw and display language must agree');
assert.equal(valuation.getScanValuationIdentity({ ...scanCard, set_id: 'provider-set' }), null);
assert.equal(valuation.getScanValuationIdentity({ ...scanCard, raw_data: { stackr: { canonical: true, cardId, variants: [canonicalVariants[0], canonicalVariants[0]] } } }), null);
assert.equal(valuation.getScanValuationIdentity({ ...scanCard, raw_data: { stackr: { canonical: true, cardId, variants: [{ ...canonicalVariants[0], variantCode: 'standard', finishCode: null }] } } }), null,
  'a default without a verified finish is not a normal card');
assert.equal(valuation.getScanValuationIdentity({ ...scanCard, raw_data: { stackr: { canonical: true, cardId, variants: [{ ...canonicalVariants[0], finishCode: null }] } } }), null,
  'a named variant without finish evidence cannot wildcard the quote finish');
assert.equal(valuation.getScanValuationIdentity({ ...scanCard, language: 'zh-hant', raw_data: { stackr: { canonical: true, cardId, variants: canonicalVariants } } })?.language, 'zh-tw');
assert.equal(valuation.createScanValuationRequest(identity, { variantId: '', condition: selection.condition }), null);
assert.equal(valuation.createScanValuationRequest(identity, { ...selection, condition: '' }), null);
assert.deepEqual(valuation.createScanValuationRequest(identity, selection), {
  reference: cardId, options: { language: 'en', setId, variant: normalId, finish: 'non_holo', condition: 'raw_near_mint', productType: 'raw_card', currency: 'GBP' },
});

function quote() {
  return {
    resolved: { variantId: normalId, matchedBy: 'canonical_uuid' as const, card: {
      cardId, set: { setId }, languageCode: 'en', collectorNumber: { value: '1' }, variants: structuredClone(canonicalVariants),
    } as StackrCard },
    price: {
      variantId: normalId, productType: 'raw_card', currency: 'GBP',
      identityKey: `raw_card|en|${setId}|1|normal|non_holo|modern|_|_|raw_near_mint|_|_`,
      status: 'market_estimate', priceType: 'market_estimate', priceBasis: 'item_price_excludes_shipping',
      estimates: { low: 8, central: 10, high: 12 }, sample: { total: 3, sold: 0, active: 0, sources: 1, dateRange: { from: null, to: null } },
      confidence: { score: 0.8, label: 'medium' }, freshness: 'fresh',
      sourceBreakdown: [{ source: 'tcgdex', sourceType: 'market_estimate' }], outliers: {}, fallbackEstimate: null,
      unavailableReason: null, calculatedAt: '2026-11-30T10:00:00Z', staleAfter: '2026-11-30T16:00:00Z', estimateVersion: 'market-pricing-v1.0.0',
    } as StackrCardPrice,
  };
}
const present = (result = quote(), chosen = selection, time = now) => valuation.presentScanValuation(identity, chosen, result, time);
assert.equal(present().amount, 10);
assert.equal(present().state, 'priced');
assert.equal(present().observedAt, null, 'estimate calculation must not be relabelled source observation');
assert.match(present().fx!, /not supplied/);
assert.match(present().detail, /Postage is excluded/);
const mismatches: [string, (result: ReturnType<typeof quote>) => void][] = [
  ['card', result => { result.resolved.card.cardId = reverseId; }],
  ['set', result => { result.resolved.card.set.setId = reverseId; }],
  ['language', result => { result.resolved.card.languageCode = 'ja'; }],
  ['number', result => { result.resolved.card.collectorNumber.value = 'TG01'; }],
  ['variant response', result => { result.price.variantId = reverseId; }],
  ['resolved variant', result => { result.resolved.variantId = reverseId; }],
  ['canonical ID', result => { result.resolved.card.variants[0].canonicalId = 'other'; }],
  ['variant code', result => { result.resolved.card.variants[0].variantCode = 'reverse_holo'; }],
  ['finish', result => { result.resolved.card.variants[0].finishCode = 'holo'; }],
  ['currency', result => { result.price.currency = 'USD'; }],
  ['graded product', result => { result.price.productType = 'graded_card'; }],
  ['condition', result => { result.price.identityKey = result.price.identityKey!.replace('raw_near_mint', 'raw_damaged'); }],
  ['edition', result => { result.price.identityKey = result.price.identityKey!.replace('|modern|', '|first_edition|'); }],
  ['identity language', result => { result.price.identityKey = result.price.identityKey!.replace('|en|', '|ja|'); }],
  ['identity finish', result => { result.price.identityKey = result.price.identityKey!.replace('|non_holo|', '|holo|'); }],
  ['missing identity', result => { result.price.identityKey = null; }],
  ['malformed identity', result => { result.price.identityKey = 'requested-card'; }],
  ['general fallback', result => { result.price.fallbackEstimate = { exact: false, identityKey: null, reason: 'general_card_estimate' }; }],
  ['printing quote', result => { result.price.quoteScope = 'printing_level'; }],
  ['general price basis', result => { result.price.priceBasis = 'general'; }],
  ['client legacy adapter', result => { result.price.estimateVersion = 'legacy-read-adapter-v1'; }],
  ['model baseline', result => { result.price.estimateVersion = 'catalogue-baseline-v2'; }],
  ['unavailable', result => { result.price.status = 'unavailable'; }],
  ['zero', result => { result.price.estimates.central = 0; }],
  ['negative', result => { result.price.estimates.central = -10; }],
  ['NaN', result => { result.price.estimates.central = NaN; }],
  ['infinite', result => { result.price.estimates.central = Infinity; }],
  ['missing source', result => { result.price.sourceBreakdown = []; }],
  ['invalid date', result => { result.price.calculatedAt = 'unknown'; }],
  ['future date', result => { result.price.calculatedAt = '2027-01-01T00:00:00Z'; }],
];
for (const [name, mutate] of mismatches) {
  const result = quote(); mutate(result);
  assert.equal(present(result).state, 'unavailable', name);
  assert.equal(present(result).amount, null, `${name} must not produce £0 or a substituted value`);
}
const stale = quote(); stale.price.staleAfter = '2026-11-30T14:00:00Z';
assert.equal(present(stale).state, 'stale', 'cached fresh flag cannot outlive expiry');
assert.equal(present(stale).amount, 10);
assert.match(present(stale).title, /Stale/);
const asking = quote(); asking.price.priceType = asking.price.status = 'asking_price_indication';
assert.equal(present(asking).title, 'Asking price indication');
const sold = quote(); sold.price.priceType = sold.price.status = 'recent_sold_value'; sold.price.provenLastSold = true;
assert.equal(present(sold).title, 'Sales-based estimate', 'an aggregate never becomes an individually evidenced last sale');
const invalidRange = quote(); invalidRange.price.estimates.low = 11; invalidRange.price.estimates.high = 9;
assert.equal(present(invalidRange).low, null); assert.equal(present(invalidRange).high, null);
const cached = quote(); Object.assign(cached.price, {
  identityKey: null, quoteScope: 'exact_variant', estimateVersion: 'legacy-market-snapshot-v1',
  status: 'legacy_cached_market_estimate', priceType: 'legacy_cached_market_estimate', primarySource: 'tcgdex', freshness: 'source_timestamped',
  sourceBreakdown: [{ sourceId: 'tcgdex', sourceType: 'legacy_cached_market_snapshot', observationCount: 0 }],
});
assert.equal(present(cached).amount, 10);
assert.equal(present(cached).title, 'Cached near-mint estimate');
assert.equal(present(cached).calculatedLabel, 'Stored estimate dated');
assert.equal(present(cached, { ...selection, condition: 'raw_damaged' }).state, 'unavailable');
const conflictingCached = structuredClone(cached); conflictingCached.price.identityKey = 'conflicting';
assert.equal(present(conflictingCached).state, 'unavailable');
const unscopedCached = structuredClone(cached); delete unscopedCached.price.quoteScope;
assert.equal(present(unscopedCached).state, 'unavailable');
const expired = quote(); expired.price.freshness = 'expired'; assert.equal(present(expired).state, 'stale');
assert.equal(valuation.presentScanValuation(identity, selection, null, now).amount, null);

function load(file: string, dependencies: Record<string, unknown>, globals: Record<string, unknown> = {}) {
  const module = { exports: {} as Record<string, any> };
  runInNewContext(ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true,
  } }).outputText, { module, exports: module.exports, console, Date, Intl, Error, setTimeout, clearTimeout,
    require: (name: string) => { assert.ok(name in dependencies, `${file} unexpectedly imported ${name}`); return dependencies[name]; }, ...globals });
  return module.exports;
}
const theme = { colors: { card: '#fff', border: '#ddd', textSoft: '#555', primary: '#6344a0', text: '#111', surface: '#eee', semantic: { selectedState: '#ece6f9' } } };
const native = { View: 'View', Pressable: 'Pressable', StyleSheet: { create: (styles: any) => styles } };
let reads: { reference: string; options: any }[] = [];
let fetchQuote: () => Promise<ReturnType<typeof quote> | null> = async () => quote();
let deadlineCallback: (() => void) | null = null;
const Component = load('components/ScanCardValuation.tsx', {
  react: React, 'react-native': native, './Text': { Text: 'Text' }, './theme-context': { useTheme: () => ({ theme }) },
  '../lib/scanValuation': { ...valuation, presentScanValuation: (i: any, s: any, r: any) => valuation.presentScanValuation(i, s, r, now) },
  '../lib/stackrDomainAdapter': { fetchStackrPrice: async (reference: string, options: any) => { reads.push({ reference, options }); return fetchQuote(); } },
}, { setTimeout: (callback: () => void) => { deadlineCallback = callback; return 1; }, clearTimeout: () => { deadlineCallback = null; } }).ScanCardValuation;
let signIns = 0;
let props = { card: scanCard, userId: null as string | null, active: true, onSignIn: () => { signIns += 1; } };
let renderer!: ReactTestRenderer;
const text = () => JSON.stringify(renderer.toJSON());
const button = (label: string) => renderer.root.findAllByType('Pressable' as any)
  .find((item) => item.props.accessibilityLabel === label || item.findAllByType('Text' as any)
    .some((node) => node.children.filter((child) => typeof child === 'string').join('') === label))!;
const press = async (label: string) => act(async () => { const item = button(label); assert.ok(item, label); assert.ok(!item.props.disabled, `${label} is disabled`); item.props.onPress(); });
await act(async () => { renderer = create(React.createElement(Component, props)); });
assert.equal(reads.length, 0);
await press('Sign in to check price'); assert.equal(signIns, 1);
props = { ...props, userId: 'owner-a' };
await act(async () => renderer.update(React.createElement(Component, props)));
assert.ok(button('Check price').props.disabled);
await press('Normal · Non-holo'); assert.ok(button('Check price').props.disabled);
await press('Near mint'); assert.equal(reads.length, 0, 'choices alone cannot issue a request');
await press('Check price');
assert.equal(reads.length, 1);
assert.deepEqual(JSON.parse(JSON.stringify(reads[0])), { ...valuation.createScanValuationRequest(identity, selection), options: { ...valuation.createScanValuationRequest(identity, selection)!.options, force: true } });
assert.match(text(), /£10.00/);
assert.match(text(), /Source observed/); assert.match(text(), /Unavailable/);
await press('Damaged'); assert.doesNotMatch(text(), /£10.00/, 'selection change clears previous quote immediately');
await press('Check price'); assert.match(text(), /No reliable price yet/); assert.doesNotMatch(text(), /£10.00/);

let resolvePending!: (value: ReturnType<typeof quote>) => void;
fetchQuote = () => new Promise((resolve) => { resolvePending = resolve; });
await press('Near mint');
await act(async () => { const check = button('Check price'); check.props.onPress(); check.props.onPress(); });
assert.equal(reads.length, 3, 'rapid double press starts one request');
props = { ...props, userId: 'owner-b' };
await act(async () => renderer.update(React.createElement(Component, props)));
assert.doesNotMatch(text(), /£10.00/); assert.ok(button('Check price').props.disabled);
await act(async () => resolvePending(quote()));
assert.doesNotMatch(text(), /£10.00/, 'previous-account request cannot restore its price');
await press('Normal · Non-holo'); await press('Near mint'); await press('Check price');
props = { ...props, active: false };
await act(async () => renderer.update(React.createElement(Component, props)));
assert.equal(renderer.toJSON(), null);
await act(async () => resolvePending(quote()));
props = { ...props, active: true };
await act(async () => renderer.update(React.createElement(Component, props)));
assert.ok(button('Check price').props.disabled); assert.doesNotMatch(text(), /£10.00/);
await press('Normal · Non-holo'); await press('Near mint'); await press('Check price');
assert.ok(deadlineCallback);
await act(async () => { deadlineCallback!(); });
assert.match(text(), /Price check timed out/);
await act(async () => resolvePending(quote())); assert.doesNotMatch(text(), /£10.00/);
fetchQuote = async () => { throw Object.assign(new Error('Offline'), { status: 503 }); };
await press('Check price again'); assert.match(text(), /Pricing service unavailable/); assert.doesNotMatch(text(), /No reliable price yet/);
fetchQuote = async () => { throw Object.assign(new Error('Expired'), { status: 401 }); };
await press('Check price again'); assert.match(text(), /Your session has expired/);
await act(async () => renderer.unmount());

const routes: string[] = [];
const capabilities = { corocoroCollections: true };
const Discovery = load('components/CollectorDiscoveryLinks.tsx', {
  react: React, 'react-native': native, 'expo-router': { router: { push: (route: string) => routes.push(route) } },
  '../lib/appCapabilities': { APP_CAPABILITIES: capabilities }, './Text': { Text: 'Text' }, './theme-context': { useTheme: () => ({ theme }) },
}).CollectorDiscoveryLinks;
await act(async () => { renderer = create(React.createElement(Discovery)); });
await press('Browse sets and card lists'); await press('Browse CoroCoro magazines and their cards');
assert.deepEqual(routes, ['/(tabs)/explore', '/corocoro']);
capabilities.corocoroCollections = false;
await act(async () => renderer.update(React.createElement(Discovery)));
assert.equal(renderer.root.findAllByType('Pressable' as any).length, 1);
await act(async () => renderer.unmount());
console.log(`Scan valuation: ${mismatches.length} rejection cases, exact/near-mint source contracts, stale/asking/sale labels, request isolation, timeout, access and discovery routes passed.`);
}
void main();
