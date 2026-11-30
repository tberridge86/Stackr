import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LOCAL_STORAGE_NAMESPACE, MODEL_LIMITS, normalizeCard, normalizeSet, createState, makeBinder,
  addChecklistTarget, addHolding, updateQuantity, setMaster, binderProgress, validateState, exportCollection, importCollection,
} from '../src/model.js';

// Synthetic canonical-shaped DTOs exercise contracts, not live catalogue coverage.
const id = (n) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const clone = (value) => structuredClone(value);
function freeze(value) {
  if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
}
function setDto(overrides = {}) {
  return { setId: id(1), languageCode: 'en', nativeName: 'Test Set', englishDisplayName: 'Test Set',
    setCode: 'TEST', printedTotal: 1, total: 1, ...overrides };
}
function cardDto(overrides = {}) {
  return {
    cardId: id(10), catalogueVersionId: id(100), languageCode: 'en',
    language: { englishName: 'English', nativeName: 'English' },
    set: { setId: id(1), nativeName: 'Test Set', englishDisplayName: 'Test Set', setCode: 'TEST' },
    names: { native: 'ピカチュウ', englishDisplay: 'Pikachu' }, collectorNumber: { value: '025' },
    defaultVariantId: id(20), variants: [{ variantId: id(20), canonicalId: 'opaque:printing-one:normal',
      variantCode: 'normal', variantLabel: 'Normal', finishCode: 'normal', finishLabel: 'Normal', image: null }],
    ...overrides,
  };
}
function secondCard() {
  return cardDto({ cardId: id(11), names: { native: 'Mew', englishDisplay: 'Mew' }, collectorNumber: { value: '026' },
    defaultVariantId: id(21), variants: [{ variantId: id(21), canonicalId: 'opaque:printing-two:normal',
      variantCode: 'normal', finishCode: 'normal' }] });
}
function editionCard() {
  const dto = cardDto();
  dto.variants = [
    { ...dto.variants[0], canonicalId: 'opaque:printing-one:unlimited', edition: 'Unlimited', editionCode: 'unlimited' },
    { ...dto.variants[0], variantId: id(22), canonicalId: 'opaque:printing-one:first', edition: '1st Edition', editionCode: 'first' },
  ];
  return dto;
}
function binderFor(card = cardDto(), options = {}) {
  return makeBinder({ name: 'My collection', cards: [card], complete: true, ...options });
}
function withBinder(binder) { return { ...createState(), binders: [binder] }; }

test('public DTO normalization preserves canonical printing, language, edition and unnumbered identity', () => {
  const dto = editionCard();
  dto.languageCode = 'zh-Hant';
  dto.collectorNumber.value = '';
  const card = normalizeCard(freeze(dto));
  assert.equal(card.cardId, id(10));
  assert.equal(card.setId, id(1));
  assert.equal(card.language, 'zh-tw');
  assert.equal(card.nativeName, 'ピカチュウ');
  assert.equal(card.englishName, 'Pikachu');
  assert.equal(card.number, '');
  assert.equal(card.catalogueVersionId, id(100));
  assert.deepEqual(card.variants.map((v) => [v.variantId, v.finishCode, v.editionCode]),
    [[id(20), 'normal', 'unlimited'], [id(22), 'normal', 'first']]);
  assert.deepEqual(normalizeCard(card), card);
  assert.equal(normalizeSet(setDto({ languageCode: 'zh-Hans' })).language, 'zh-cn');
  for (const code of ['fr', 'de', 'es', 'it', 'pt-br', 'id', 'th']) {
    assert.equal(normalizeCard(cardDto({ languageCode: code })).language, code);
    assert.equal(normalizeSet(setDto({ languageCode: code })).language, code);
  }
  assert.throws(() => normalizeCard(cardDto({ languageCode: 'zh' })), /ambiguous/);
  assert.throws(() => normalizeCard(cardDto({ languageCode: 'en', language: 'ja' })), /disagree/);
});

test('native scanner rows must carry matching canonical identity, set and language', () => {
  const dto = cardDto({ languageCode: 'zh-tw' });
  const native = {
    id: dto.cardId, set_id: dto.set.setId, language: 'zh-Hant', number: dto.collectorNumber.value,
    name: dto.names.native, set_name: 'Test Set',
    raw_data: { language: 'zh-tw', local_name: dto.names.native, english_display_name: dto.names.englishDisplay,
      set: { id: dto.set.setId, set_code: 'TEST' },
      stackr: { canonical: true, cardId: dto.cardId, catalogueVersionId: dto.catalogueVersionId,
        defaultVariantId: dto.defaultVariantId, variants: dto.variants } },
  };
  assert.deepEqual(normalizeCard(native), normalizeCard(dto));
  for (const mutate of [
    (row) => { row.raw_data.stackr.cardId = id(11); },
    (row) => { row.raw_data.stackr.canonical = false; },
    (row) => { row.raw_data.language = 'en'; },
    (row) => { row.raw_data.set.id = id(2); },
  ]) { const invalid = clone(native); mutate(invalid); assert.throws(() => normalizeCard(invalid)); }
});

test('unknown physical version never fills a master slot, even for a one-variant printing', () => {
  const initial = freeze(binderFor());
  assert.throws(() => addHolding(initial, cardDto(), { quantity: 1 }), /explicitly/);
  const held = addHolding(initial, cardDto(), { variantId: null, condition: null, quantity: 2 });
  assert.equal(held.holdings[0].variantStatus, 'unassigned');
  assert.equal(held.holdings[0].variantId, null);
  assert.deepEqual(binderProgress(held), { owned: 1, total: 1, knownTotal: 1, copies: 2,
    unassignedCopies: 2, catalogueComplete: true, complete: true, master: false });
  const master = setMaster(held, true);
  assert.equal(binderProgress(master).owned, 0);
  assert.equal(binderProgress(master).total, 1);
  assert.equal(binderProgress(master).complete, false);
  assert.equal(initial.holdings.length, 0);
  assert.equal(addHolding(initial, cardDto(), { variantId: 'unassigned' }).holdings[0].variantId, null);
});

test('editions sharing a finish stay distinct; quantities and grades do not multiply goal slots', () => {
  const card = editionCard();
  let binder = binderFor(card, { master: true });
  binder = addHolding(binder, card, { variantId: id(20), condition: 'Near Mint', quantity: 3 });
  binder = addHolding(binder, card, { variantId: id(20), condition: 'Played', quantity: 1 });
  binder = addHolding(binder, card, { variantId: id(20), condition: null, grade: { grader: 'PSA', value: '9' }, quantity: 1 });
  assert.equal(binderProgress(binder).owned, 1);
  assert.equal(binderProgress(binder).total, 2);
  assert.equal(binderProgress(binder).copies, 5);
  assert.equal(binderProgress(binder).complete, false);
  binder = addHolding(binder, card, { variantId: id(22), condition: 'NM', quantity: 1 });
  assert.equal(binderProgress(binder).owned, 2);
  assert.equal(binderProgress(binder).complete, true);
  assert.equal(binder.holdings.length, 4);
  assert.deepEqual(binder.holdings[2].grade, { grader: 'PSA', value: '9' });
  assert.equal(binder.holdings[1].condition, 'Played');
});

test('master toggle is price-independent and preserves all owned copies and physical details', () => {
  const card = editionCard();
  card.prices = { normal: null, first: 0, inventedFinish: 1000 };
  let binder = binderFor(card);
  binder = addHolding(binder, card, { variantId: id(22), condition: 'LP', grade: { grader: 'CGC', value: '9.5' }, quantity: 2 });
  binder = addHolding(binder, card, { variantId: null, quantity: 4 });
  const before = clone(binder);
  const master = setMaster(freeze(binder), true);
  assert.equal(binderProgress(master).total, 2);
  assert.equal(binderProgress(master).copies, 6);
  assert.deepEqual(master.holdings, before.holdings);
  assert.deepEqual(master.checklist, before.checklist);
  assert.deepEqual(setMaster(master, false), before);
  assert.equal('prices' in master.checklist.cards[0], false);
});

test('exact lots merge, separate grade/condition lots remain distinct, and quantity zero removes only that lot', () => {
  let binder = binderFor();
  binder = addHolding(binder, cardDto(), { variantId: id(20), condition: 'NM', quantity: 2 });
  binder = addHolding(binder, cardDto(), { variantId: id(20), condition: 'NM', quantity: 3 });
  binder = addHolding(binder, cardDto(), { variantId: id(20), condition: null, grade: { grader: 'PSA', value: '10' }, quantity: 1 });
  assert.equal(binder.holdings.length, 2);
  assert.equal(binder.holdings[0].quantity, 5);
  const removed = updateQuantity(freeze(binder), binder.holdings[0].key, 0);
  assert.equal(removed.holdings.length, 1);
  assert.deepEqual(removed.holdings[0].grade, { grader: 'PSA', value: '10' });
  assert.equal(binder.holdings.length, 2);
  for (const quantity of [-1, 0.5, 1000, NaN, '2']) assert.throws(() => updateQuantity(binder, binder.holdings[0].key, quantity), /integer/);
  assert.throws(() => updateQuantity(binder, 'not-a-holding', 1), /no longer exists/);
  assert.throws(() => addHolding(binder, cardDto(), { variantId: id(20), condition: 'NM', quantity: 995 }), /integer/);
});

test('custom binder targets include unowned cards; an added printing extends rather than replaces the checklist', () => {
  const first = binderFor(cardDto());
  const second = addHolding(first, secondCard(), { variantId: id(21), quantity: 1 });
  assert.equal(second.checklist.cards.length, 2);
  assert.equal(second.checklist.complete, true);
  assert.equal(binderProgress(second).owned, 1);
  assert.equal(binderProgress(second).total, 2);
  assert.equal(first.checklist.cards.length, 1);
  assert.equal(first.holdings.length, 0);
});

test('checklist-only targets create no ownership, preserve existing lots and reject a foreign set', () => {
  const empty = freeze(makeBinder({ name: 'Wishlist' }));
  const wanted = addChecklistTarget(empty, cardDto());
  assert.deepEqual(wanted.holdings, []);
  assert.equal(wanted.checklist.complete, true);
  assert.equal(binderProgress(wanted).owned, 0);
  assert.equal(binderProgress(wanted).total, 1);
  assert.equal(empty.checklist.cards.length, 0);

  const owned = freeze(addHolding(binderFor(), cardDto(), {
    variantId: id(20), condition: 'LP', grade: { grader: 'PSA', value: '8' }, quantity: 2,
  }));
  const extended = addChecklistTarget(owned, secondCard());
  assert.equal(extended.checklist.cards.length, 2);
  assert.deepEqual(extended.holdings, owned.holdings);
  assert.equal(binderProgress(extended).copies, 2);
  assert.deepEqual(addChecklistTarget(extended, secondCard()), extended, 'repeating a wanted target must not add a goal or copy');
  assert.equal(owned.checklist.cards.length, 1);

  const setBinder = freeze(binderFor(cardDto(), { set: setDto() }));
  const extendedSet = addChecklistTarget(setBinder, secondCard());
  assert.equal(extendedSet.checklist.complete, false);
  assert.deepEqual(extendedSet.holdings, []);
  const foreign = secondCard(); foreign.set.setId = id(2);
  assert.throws(() => addChecklistTarget(setBinder, foreign), /cannot mix/);
  assert.equal(setBinder.checklist.cards.length, 1);
  assert.equal(setBinder.checklist.complete, true);
});

test('partial, empty or variant-incomplete catalogue facts cannot claim master completion', () => {
  const set = setDto({ total: 2, printedTotal: 2 });
  const partial = makeBinder({ name: 'Partial set', set, cards: [cardDto()], complete: false });
  assert.equal(binderProgress(partial).total, null);
  assert.equal(binderProgress(partial).knownTotal, 1);
  assert.equal(binderProgress(partial).complete, false);
  assert.throws(() => makeBinder({ name: 'False complete', set, cards: [cardDto()], complete: true }), /partial/);
  assert.throws(() => makeBinder({ name: 'Empty', cards: [], complete: true }), /empty/);
  const unknown = binderFor(cardDto({ defaultVariantId: null, variants: [] }), { master: true });
  assert.equal(binderProgress(unknown).total, null);
  assert.equal(binderProgress(unknown).complete, false);
  assert.equal(binderProgress(makeBinder({ name: 'Empty custom' })).complete, false);
});

test('set binders reject foreign language/set identities and added unlisted cards invalidate completeness', () => {
  const binder = binderFor(cardDto(), { set: setDto() });
  const added = addHolding(binder, secondCard(), { variantId: null });
  assert.equal(added.checklist.complete, false);
  assert.equal(binderProgress(added).total, null);
  const foreign = secondCard(); foreign.set.setId = id(2);
  assert.throws(() => addHolding(binder, foreign, { variantId: null }), /cannot mix/);
  const wrongLanguage = secondCard(); wrongLanguage.languageCode = 'ja';
  assert.throws(() => addHolding(binder, wrongLanguage, { variantId: null }), /cannot mix/);
  assert.equal(binder.checklist.cards.length, 1);
});

test('ambiguous or foreign variant facts and absent defaults fail closed', () => {
  const mutations = [
    (dto) => { dto.cardId = 'legacy:same-card-name'; },
    (dto) => { dto.setId = id(2); },
    (dto) => { dto.variants[0].cardId = id(11); },
    (dto) => { dto.variants[0].setId = id(2); },
    (dto) => { dto.defaultVariantId = id(21); },
    (dto) => { dto.variants.push(clone(dto.variants[0])); },
    (dto) => { dto.variants.push({ ...dto.variants[0], variantId: id(22) }); },
  ];
  for (const mutate of mutations) { const dto = cardDto(); mutate(dto); assert.throws(() => normalizeCard(dto)); }
  assert.throws(() => addHolding(binderFor(), cardDto(), { variantId: id(21) }), /selected variant|belonging/);
});

test('display label updates may not change the exact saved physical identity', () => {
  const binder = binderFor();
  const renamed = cardDto(); renamed.variants[0].variantLabel = 'Regular';
  assert.equal(addHolding(binder, renamed, { variantId: id(20) }).holdings.length, 1);
  const wrong = cardDto(); wrong.variants[0].finishCode = 'holo';
  assert.throws(() => addHolding(binder, wrong, { variantId: id(20) }), /differs/);
  const relabelledPrinting = cardDto(); relabelledPrinting.collectorNumber.value = '999';
  assert.throws(() => addHolding(binder, relabelledPrinting, { variantId: null }), /conflicts/);
});

test('only approved exact printing artwork or explicitly ordinary shared artwork is retained', () => {
  const dto = cardDto();
  dto.variants[0].image = { permissionStatus: 'approved', assetType: 'card_image', cardId: id(10),
    setId: id(1), variantId: id(20), unavailableReason: null,
    deliveryUrl: 'https://assets.stackrtcg.com/existing-card.webp', sourceAttribution: 'Approved source',
    derivatives: [{ role: 'card-grid', deliveryUrl: 'https://assets.stackrtcg.com/existing-grid.webp' }] };
  assert.equal(normalizeCard(dto).imageUrl, 'https://assets.stackrtcg.com/existing-grid.webp');
  const provider = clone(dto);
  provider.variants[0].image.derivatives[0].deliveryUrl = 'https://images.pokemontcg.io/existing/1.png';
  assert.equal(normalizeCard(provider).imageUrl, 'https://images.pokemontcg.io/existing/1.png');
  provider.variants[0].image.permissionStatus = 'unknown';
  assert.equal(normalizeCard(provider).imageUrl, null);
  provider.variants[0].image.permissionStatus = 'approved';
  provider.variants[0].image.derivatives[0].deliveryUrl = 'https://assets.tcgdex.net/en/existing/1/low.webp';
  assert.equal(normalizeCard(provider).imageUrl, null, 'stored pointers do not replace the live controlled-reference contract');
  for (const mutate of [
    (v) => { v.image.permissionStatus = 'unreviewed'; },
    (v) => { v.image.cardId = id(11); },
    (v) => { v.image.setId = id(2); },
    (v) => { v.image.unavailableReason = 'withheld'; },
    (v) => { v.image.derivatives[0].deliveryUrl = 'javascript:alert(1)'; },
  ]) { const bad = clone(dto); mutate(bad.variants[0]); assert.equal(normalizeCard(bad).imageUrl, null); }
  const shared = clone(dto);
  Object.assign(shared.variants[0], { nativeImageStatus: 'same_artwork_reference', sameArtworkAsVariantId: id(22), imageVariantId: id(22) });
  shared.variants[0].image.variantId = id(22);
  assert.ok(normalizeCard(shared).imageUrl);
  shared.variants[0].variantCode = 'first_edition';
  assert.equal(normalizeCard(shared).imageUrl, null);
});

test('backup round trip is local-only, bounded, deeply copied and leaves the input untouched', () => {
  const binder = addHolding(binderFor(editionCard()), editionCard(), {
    variantId: id(22), condition: 'Lightly played', grade: { grader: 'BGS', value: '8.5' }, quantity: 2,
  });
  const original = freeze(withBinder(binder));
  const json = exportCollection(original);
  const imported = importCollection(json);
  assert.deepEqual(imported, original);
  assert.notEqual(imported.binders[0], original.binders[0]);
  imported.binders[0].holdings[0].quantity = 8;
  assert.equal(original.binders[0].holdings[0].quantity, 2);
  assert.equal(new TextEncoder().encode(json).byteLength <= MODEL_LIMITS.importBytes, true);
  assert.match(LOCAL_STORAGE_NAMESPACE, /^stackr:collector-web:local:/);
  assert.deepEqual(createState(), { schemaVersion: 1, scope: 'browser-local', binders: [] });
});

test('imports reject account claims, unsupported versions, executable strings and unknown nested fields', () => {
  const state = withBinder(binderFor());
  const invalid = [
    { ...state, scope: 'stackr-account' }, { ...state, schemaVersion: 2 }, { ...state, ownerId: id(500) },
    { ...state, accessToken: 'not-a-real-token' },
  ];
  for (const value of invalid) assert.throws(() => importCollection(JSON.stringify(value)));
  const mutations = [
    (s) => { s.binders[0].name = '<img src=x onerror=alert(1)>'; },
    (s) => { s.binders[0].checklist.cards[0].name = '<script>alert(1)</script>'; },
    (s) => { s.binders[0].checklist.cards[0].imageUrl = 'javascript:alert(1)'; },
    (s) => { s.binders[0].checklist.cards[0].imageUrl = 'https://assets.stackrtcg.com.attacker.example/a'; },
    (s) => { s.binders[0].checklist.cards[0].imageUrl = 'https://user:pass@assets.stackrtcg.com/a'; },
    (s) => { s.binders[0].checklist.cards[0].variants[0].ownerId = id(500); },
  ];
  for (const mutate of mutations) { const changed = clone(state); mutate(changed); assert.throws(() => importCollection(JSON.stringify(changed))); }
  assert.throws(() => importCollection('{"schemaVersion":1,"scope":"browser-local","binders":[],"__proto__":{"polluted":true}}'), /unsupported/);
  assert.equal({}.polluted, undefined);
  const safe = clone(state); safe.binders[0].name = "Jack's ポケモン & promos";
  assert.equal(importCollection(JSON.stringify(safe)).binders[0].name, safe.binders[0].name);
});

test('imports reject tampered holding scopes, keys, assignment status and duplicate lots', () => {
  const binder = addHolding(binderFor(), cardDto(), { variantId: id(20), condition: 'NM' });
  const state = withBinder(binder);
  for (const mutate of [
    (h) => { h.cardId = id(11); }, (h) => { h.setId = id(2); }, (h) => { h.language = 'ja'; },
    (h) => { h.variantId = id(21); }, (h) => { h.variantStatus = 'unassigned'; },
    (h) => { h.condition = 'Played'; }, (h) => { h.quantity = 0; },
  ]) {
    const changed = clone(state); mutate(changed.binders[0].holdings[0]);
    assert.throws(() => importCollection(JSON.stringify(changed)));
  }
  const duplicate = clone(state); duplicate.binders[0].holdings.push(clone(duplicate.binders[0].holdings[0]));
  assert.throws(() => validateState(duplicate), /duplicate/);
});

test('opaque IDs cannot be silently rebound across cards, sets, languages or binders', () => {
  const first = binderFor();
  const changedNumber = cardDto(); changedNumber.collectorNumber.value = '999';
  const conflicting = { ...createState(), binders: [first, binderFor(changedNumber)] };
  assert.throws(() => validateState(conflicting), /conflicting/);
  const sameVariant = secondCard(); sameVariant.defaultVariantId = id(20); sameVariant.variants[0].variantId = id(20);
  assert.throws(() => makeBinder({ name: 'Bad', cards: [cardDto(), sameVariant], complete: true }), /variant UUID/);
  const sameCanonical = secondCard(); sameCanonical.variants[0].canonicalId = cardDto().variants[0].canonicalId;
  assert.throws(() => makeBinder({ name: 'Bad', cards: [cardDto(), sameCanonical], complete: true }), /canonical variant/);
  const japanese = secondCard(); japanese.languageCode = 'ja';
  assert.throws(() => validateState({ ...createState(), binders: [first, binderFor(japanese)] }), /set UUID/);
  assert.throws(() => validateState({ ...createState(), binders: [first, clone(first)] }), /duplicate/);
});

test('collection and import bounds reject malformed or oversized input before replacement', () => {
  assert.throws(() => importCollection('{'), /JSON/);
  assert.throws(() => importCollection(' '.repeat(MODEL_LIMITS.importBytes + 1)), /size limit/);
  assert.throws(() => importCollection(null), /size limit/);
  assert.throws(() => makeBinder({ name: 'Too many cards', cards: Array(MODEL_LIMITS.cardsPerBinder + 1).fill(cardDto()) }), /at most/);
  assert.throws(() => validateState({ ...createState(), binders: Array(MODEL_LIMITS.binders + 1).fill(binderFor()) }), /at most/);
  const cyclic = createState(); cyclic.binders.push(cyclic);
  assert.throws(() => validateState(cyclic), /serialized/);
  const state = freeze(withBinder(binderFor()));
  const before = exportCollection(state);
  assert.throws(() => importCollection('{"schemaVersion":1}'));
  assert.equal(exportCollection(state), before);
});
