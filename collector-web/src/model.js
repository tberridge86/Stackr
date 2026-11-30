/** Independent browser collections. This module has no account, network or storage side effects. */
export const LOCAL_STORAGE_NAMESPACE = 'stackr:collector-web:local:v1';
export const MODEL_LIMITS = Object.freeze({
  importBytes: 2_000_000, binders: 50, cardsPerBinder: 1000,
  variantsPerCard: 32, holdingsPerBinder: 3000, quantity: 999,
});
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Keep additional catalogue languages intact; this is not the scanner's five-language OCR support list.
const LANGUAGE_TAG = /^[a-z]{2,3}(?:-[a-z]{4})?(?:-(?:[a-z]{2}|\d{3}))?$/;
// Existing native catalogue providers. A host alone never grants display permission:
// raw DTO artwork must also pass approvedArtwork's asset/printing/variant checks.
const ARTWORK_HOSTS = new Set(['assets.stackrtcg.com', 'images.pokemontcg.io', 'images.scrydex.com']);
const CARD_KEYS = ['cardId', 'setId', 'language', 'name', 'nativeName', 'englishName', 'number', 'setName', 'setCode',
  'catalogueVersionId', 'defaultVariantId', 'variants', 'imageUrl', 'imageAttribution'];
const VARIANT_KEYS = ['variantId', 'canonicalId', 'variantCode', 'variantLabel', 'finishCode', 'finishLabel', 'edition', 'editionCode', 'editionLabel'];
const SET_KEYS = ['setId', 'language', 'name', 'nativeName', 'englishName', 'setCode', 'printedTotal', 'total'];
const fail = (message) => { throw new Error(message); };
const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
function object(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`${label} must be an object.`);
  return value;
}
function keys(value, allowed, label) {
  object(value, label);
  for (const key of Object.keys(value)) if (!allowed.includes(key)) fail(`${label} has an unsupported field: ${key}.`);
}
function text(value, label, max = 200, nullable = true) {
  if (value == null) { if (nullable) return null; fail(`${label} is required.`); }
  if (typeof value !== 'string') fail(`${label} must be text.`);
  const result = value.trim();
  if (!result) { if (nullable) return null; fail(`${label} is required.`); }
  if (result.length > max || /[<>\u0000-\u001f\u007f]/u.test(result)) fail(`${label} contains unsupported text.`);
  return result;
}
function uuid(value, label, nullable = false) {
  if (value == null && nullable) return null;
  if (typeof value !== 'string' || !UUID.test(value)) fail(`${label} must be an exact canonical UUID.`);
  return value.toLowerCase();
}
function language(value) {
  const raw = text(value, 'Card language', 20, false).toLowerCase();
  const normalized = ({ 'zh-hans': 'zh-cn', 'zh-hans-cn': 'zh-cn', 'zh-hant': 'zh-tw', 'zh-hant-tw': 'zh-tw' })[raw] ?? raw;
  if (normalized === 'zh' || !LANGUAGE_TAG.test(normalized)) fail('Card language is unsupported or ambiguous.');
  return normalized;
}
function integer(value, label, max, min = 0, nullable = false) {
  if (value == null && nullable) return null;
  if (!Number.isSafeInteger(value) || value < min || value > max) fail(`${label} must be an integer from ${min} to ${max}.`);
  return value;
}
function list(value, label, max) {
  if (!Array.isArray(value) || value.length > max) fail(`${label} must be an array with at most ${max} entries.`);
  return value;
}
function boolean(value, label) {
  if (typeof value !== 'boolean') fail(`${label} must be true or false.`);
  return value;
}
function unique(values, label) {
  if (new Set(values).size !== values.length) fail(`${label} contains duplicate identities.`);
}
function imageUrl(value) {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' || value.length > 2048) fail('Artwork URL is invalid.');
  let url;
  try { url = new URL(value); } catch { fail('Artwork URL is invalid.'); }
  if (url.protocol !== 'https:' || !ARTWORK_HOSTS.has(url.hostname) || url.username || url.password || url.port) {
    fail('Artwork must use an approved catalogue asset host.');
  }
  return url.href;
}
function approvedArtwork(dto, cardId, setId, defaultVariantId) {
  const selected = (dto.variants ?? []).find((variant) => variant.variantId?.toLowerCase() === defaultVariantId);
  const asset = selected?.image;
  if (!asset || asset.permissionStatus !== 'approved' || asset.assetType !== 'card_image' || asset.unavailableReason
    || asset.cardId?.toLowerCase() !== cardId || (asset.setId && asset.setId.toLowerCase() !== setId)) return { imageUrl: null, imageAttribution: null };
  const ordinary = ['normal', 'holo', 'reverse_holo'].includes(selected.variantCode)
    && (selected.finishCode == null || ['normal', 'holo', 'reverse_holo'].includes(selected.finishCode));
  const exact = asset.variantId?.toLowerCase() === defaultVariantId;
  const source = (dto.variants ?? []).find((variant) => variant.variantId === asset.variantId);
  const ordinarySource = !source || (['normal', 'holo', 'reverse_holo'].includes(source.variantCode)
    && (source.finishCode == null || ['normal', 'holo', 'reverse_holo'].includes(source.finishCode))
    && (!selected.artworkKey || !source.artworkKey || selected.artworkKey === source.artworkKey));
  const shared = ordinary && ordinarySource && selected.nativeImageStatus === 'same_artwork_reference'
    && selected.sameArtworkAsVariantId && selected.imageVariantId === selected.sameArtworkAsVariantId
    && asset.variantId === selected.sameArtworkAsVariantId;
  if (!exact && !(asset.variantId == null && ordinary) && !shared) return { imageUrl: null, imageAttribution: null };
  const derivative = (asset.derivatives ?? []).find((entry) => entry.role === 'card-grid');
  try {
    return { imageUrl: imageUrl(derivative?.deliveryUrl ?? derivative?.url ?? asset.deliveryUrl),
      imageAttribution: text(asset.sourceAttribution, 'Artwork attribution', 250) };
  } catch { return { imageUrl: null, imageAttribution: null }; }
}

export function normalizeSet(dto) {
  object(dto, 'Set');
  const displayName = text(dto.name, 'Set name');
  const nativeName = text(dto.nativeName, 'Native set name');
  const englishName = text(dto.englishDisplayName ?? dto.englishName, 'English set name');
  return {
    setId: uuid(dto.setId, 'Set ID'), language: language(dto.languageCode ?? dto.language),
    name: text(englishName ?? nativeName ?? displayName, 'Set name', 200, false), nativeName, englishName,
    setCode: text(dto.setCode, 'Set code', 60),
    printedTotal: integer(dto.printedTotal, 'Printed total', 10000, 0, true),
    total: integer(dto.total, 'Published total', 10000, 0, true),
  };
}

/** Accept public API DTOs, this module's normalized cards, and canonical native scanner rows. */
export function normalizeCard(input) {
  object(input, 'Card');
  const legacy = own(input, 'id') && !own(input, 'cardId');
  let dto = input;
  if (legacy) {
    const canonical = input.raw_data?.stackr;
    if (canonical?.canonical !== true || canonical.cardId !== input.id) fail('Scanner card has no matching canonical identity.');
    if (input.raw_data.language && input.language && language(input.raw_data.language) !== language(input.language)) fail('Scanner card languages disagree.');
    if (input.raw_data.set?.id && uuid(input.raw_data.set.id, 'Scanner set ID') !== uuid(input.set_id, 'Card set ID')) fail('Scanner card set identities disagree.');
    if (canonical.setId && uuid(canonical.setId, 'Scanner canonical set ID') !== uuid(input.set_id, 'Card set ID')) fail('Scanner card set identities disagree.');
    dto = { cardId: input.id, setId: input.set_id, language: input.language ?? input.raw_data.language,
      name: input.name, nativeName: input.raw_data.local_name, englishName: input.raw_data.english_display_name,
      number: input.number, setName: input.set_name, setCode: input.raw_data.set?.set_code,
      catalogueVersionId: canonical.catalogueVersionId, defaultVariantId: canonical.defaultVariantId, variants: canonical.variants };
  }
  const cardId = uuid(dto.cardId, 'Card ID');
  const setId = uuid(dto.set?.setId ?? dto.setId, 'Card set ID');
  if (dto.setId && dto.set?.setId && uuid(dto.setId, 'Card set ID') !== setId) fail('Card set identities disagree.');
  const cardLanguage = language(dto.languageCode ?? dto.language);
  if (typeof dto.language === 'string' && dto.languageCode && language(dto.language) !== cardLanguage) fail('Card languages disagree.');
  const variants = list(dto.variants ?? [], 'Canonical variants', MODEL_LIMITS.variantsPerCard).map((variant) => {
    object(variant, 'Variant');
    if (variant.cardId && uuid(variant.cardId, 'Variant card ID') !== cardId) fail('Variant belongs to another printing.');
    if (variant.setId && uuid(variant.setId, 'Variant set ID') !== setId) fail('Variant belongs to another set.');
    return {
      variantId: uuid(variant.variantId, 'Variant ID'), canonicalId: text(variant.canonicalId, 'Canonical variant identity', 512, false),
      variantCode: text(variant.variantCode, 'Variant code', 80, false), variantLabel: text(variant.variantLabel, 'Variant label', 160),
      finishCode: text(variant.finishCode, 'Finish code', 80), finishLabel: text(variant.finishLabel, 'Finish label', 160),
      edition: text(variant.edition ?? variant.editionHint, 'Edition', 80),
      editionCode: text(variant.editionCode, 'Edition code', 80), editionLabel: text(variant.editionLabel, 'Edition label', 160),
    };
  });
  unique(variants.map((variant) => variant.variantId), 'Variants');
  unique(variants.map((variant) => variant.canonicalId), 'Canonical variants');
  const defaultVariantId = uuid(dto.defaultVariantId, 'Default variant ID', true);
  if (defaultVariantId && !variants.some((variant) => variant.variantId === defaultVariantId)) fail('Default variant is absent from this printing.');
  const nativeName = text(dto.names?.native ?? dto.nativeName, 'Native card name');
  const englishName = text(dto.names?.englishDisplay ?? dto.englishName, 'English card name');
  const displayName = text(dto.name, 'Card name');
  const artwork = !legacy && own(dto, 'imageUrl')
    ? { imageUrl: imageUrl(dto.imageUrl), imageAttribution: text(dto.imageAttribution, 'Artwork attribution', 250) }
    : approvedArtwork(dto, cardId, setId, defaultVariantId);
  return {
    cardId, setId, language: cardLanguage,
    name: text(englishName ?? nativeName ?? displayName, 'Card name', 200, false), nativeName, englishName,
    number: text(dto.collectorNumber?.value ?? dto.number, 'Collector number', 60) ?? '',
    setName: text(dto.set?.englishDisplayName ?? dto.set?.nativeName ?? dto.setName, 'Card set name'),
    setCode: text(dto.set?.setCode ?? dto.setCode, 'Card set code', 60),
    catalogueVersionId: uuid(dto.catalogueVersionId, 'Catalogue version ID', true), defaultVariantId, variants, ...artwork,
  };
}

function normalizedGrade(value) {
  if (value == null) return null;
  keys(value, ['grader', 'value'], 'Grade');
  return { grader: text(value.grader, 'Grading company', 32, false), value: text(value.value, 'Grade value', 24, false) };
}
function variantIdentity(variant) {
  return JSON.stringify([variant.variantId, variant.canonicalId, variant.variantCode, variant.finishCode,
    variant.edition, variant.editionCode, variant.editionLabel]);
}
function validateCatalogueIdentities(cards, sets = []) {
  const cardIdentities = new Map(), variantIdentities = new Map(), canonicalIdentities = new Map(), setLanguages = new Map();
  const setLanguage = (setId, cardLanguage) => {
    if (setLanguages.has(setId) && setLanguages.get(setId) !== cardLanguage) fail('A set UUID has conflicting languages.');
    setLanguages.set(setId, cardLanguage);
  };
  for (const set of sets) setLanguage(set.setId, set.language);
  for (const card of cards) {
    const identity = JSON.stringify([card.setId, card.language, card.number]);
    if (cardIdentities.has(card.cardId) && cardIdentities.get(card.cardId) !== identity) fail('A card UUID has conflicting set, language or printing identities.');
    cardIdentities.set(card.cardId, identity);
    setLanguage(card.setId, card.language);
    for (const variant of card.variants) {
      const identity = JSON.stringify([card.cardId, variantIdentity(variant)]);
      if (variantIdentities.has(variant.variantId) && variantIdentities.get(variant.variantId) !== identity) fail('A variant UUID has conflicting printing or edition identities.');
      variantIdentities.set(variant.variantId, identity);
      const canonicalOwner = JSON.stringify([card.cardId, variant.variantId]);
      if (canonicalIdentities.has(variant.canonicalId) && canonicalIdentities.get(variant.canonicalId) !== canonicalOwner) fail('A canonical variant identity has conflicting printing or variant UUIDs.');
      canonicalIdentities.set(variant.canonicalId, canonicalOwner);
    }
  }
}
function holdingKey(holding) {
  return `holding:${encodeURIComponent(JSON.stringify([holding.cardId, holding.setId, holding.language,
    holding.variantId, holding.condition, holding.grade?.grader ?? null, holding.grade?.value ?? null]))}`;
}
function normalizeHolding(input, cards) {
  keys(input, ['key', 'cardId', 'setId', 'language', 'variantId', 'variantStatus', 'condition', 'grade', 'quantity'], 'Holding');
  const cardId = uuid(input.cardId, 'Holding card ID');
  const setId = uuid(input.setId, 'Holding set ID');
  const cardLanguage = language(input.language);
  const card = cards.find((candidate) => candidate.cardId === cardId);
  if (!card || card.setId !== setId || card.language !== cardLanguage) fail('Holding does not match its exact checklist printing.');
  const variantId = uuid(input.variantId, 'Holding variant ID', true);
  if (variantId && !card.variants.some((variant) => variant.variantId === variantId)) fail('Holding variant belongs to another printing or is unresolved.');
  const variantStatus = variantId ? 'assigned' : 'unassigned';
  if (input.variantStatus !== variantStatus) fail('Holding assignment status is inconsistent.');
  const holding = { cardId, setId, language: cardLanguage, variantId, variantStatus,
    condition: text(input.condition, 'Raw condition', 64), grade: normalizedGrade(input.grade),
    quantity: integer(input.quantity, 'Quantity', MODEL_LIMITS.quantity, 1) };
  const key = holdingKey(holding);
  if (input.key !== key) fail('Holding key does not match its identity and physical details.');
  return { key, ...holding };
}
function validateBinder(input) {
  keys(input, ['id', 'name', 'set', 'master', 'checklist', 'holdings'], 'Binder');
  if (typeof input.id !== 'string' || !input.id.startsWith('local-') || !UUID.test(input.id.slice(6))) fail('Binder ID must belong to the local collection namespace.');
  const set = input.set == null ? null : (keys(input.set, SET_KEYS, 'Set'), normalizeSet(input.set));
  keys(input.checklist, ['cards', 'complete'], 'Checklist');
  const cards = list(input.checklist.cards, 'Checklist cards', MODEL_LIMITS.cardsPerBinder).map((card) => {
    keys(card, CARD_KEYS, 'Card');
    list(card.variants, 'Variants', MODEL_LIMITS.variantsPerCard).forEach((variant) => keys(variant, VARIANT_KEYS, 'Variant'));
    const normalized = normalizeCard(card);
    if (set && (normalized.setId !== set.setId || normalized.language !== set.language)) fail('A set binder cannot mix set or language identities.');
    return normalized;
  });
  unique(cards.map((card) => card.cardId), 'Checklist');
  validateCatalogueIdentities(cards, set ? [set] : []);
  const complete = boolean(input.checklist.complete, 'Checklist completeness');
  const expected = set?.total ?? set?.printedTotal;
  if (complete && (!cards.length || (expected != null && cards.length < expected))) fail('A partial or empty catalogue checklist cannot be complete.');
  const holdings = list(input.holdings, 'Holdings', MODEL_LIMITS.holdingsPerBinder).map((holding) => normalizeHolding(holding, cards));
  unique(holdings.map((holding) => holding.key), 'Holdings');
  return { id: input.id, name: text(input.name, 'Binder name', 120, false), set,
    master: boolean(input.master, 'Master mode'), checklist: { cards, complete }, holdings };
}
function newId() {
  if (globalThis.crypto?.randomUUID) return `local-${globalThis.crypto.randomUUID()}`;
  // A local record identifier, never an account credential or authorization token.
  return 'local-xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const random = Math.floor(Math.random() * 16); return (char === 'x' ? random : (random & 3) | 8).toString(16);
  });
}
export function createState() { return { schemaVersion: 1, scope: 'browser-local', binders: [] }; }

export function makeBinder({ name, set = null, cards = [], complete = false, master = false }) {
  return validateBinder({ id: newId(), name, set: set ? normalizeSet(set) : null, master,
    checklist: { cards: list(cards, 'Checklist cards', MODEL_LIMITS.cardsPerBinder).map(normalizeCard), complete }, holdings: [] });
}

/** Add a wanted printing to the checklist without inventing any owned copy. */
export function addChecklistTarget(binder, inputCard) {
  const next=validateBinder(binder),card=normalizeCard(inputCard);
  validateCatalogueIdentities([...next.checklist.cards,card],next.set?[next.set]:[]);
  if(!next.checklist.cards.some(existing=>existing.cardId===card.cardId)){
    next.checklist.cards.push(card);
    next.checklist.complete=next.set?false:true;
  }
  return validateBinder(next);
}

export function addHolding(binder, inputCard, options) {
  const next = validateBinder(binder);
  const incoming = normalizeCard(inputCard);
  object(options, 'Holding options');
  keys(options, ['variantId', 'condition', 'grade', 'quantity'], 'Holding options');
  if (!own(options, 'variantId')) fail('Choose an exact variant or explicitly leave it unassigned.');
  const variantId = options.variantId === 'unassigned' ? null : uuid(options.variantId, 'Selected variant ID', true);
  const existingCard = next.checklist.cards.find((card) => card.cardId === incoming.cardId);
  if (existingCard && (existingCard.setId !== incoming.setId || existingCard.language !== incoming.language || existingCard.number !== incoming.number)) {
    fail('The incoming card conflicts with the saved printing identity.');
  }
  if (existingCard && variantId) {
    const previous = existingCard.variants.find((variant) => variant.variantId === variantId);
    const received = incoming.variants.find((variant) => variant.variantId === variantId);
    if (!previous || !received || variantIdentity(previous) !== variantIdentity(received)) fail('The selected variant differs from the saved checklist. Reload its catalogue facts.');
  }
  if (!existingCard) {
    next.checklist.cards.push(incoming);
    if (next.set) next.checklist.complete = false;
  }
  const card = existingCard ?? incoming;
  if (variantId && !card.variants.some((variant) => variant.variantId === variantId)) fail('Choose a variant belonging to this exact printing.');
  const holding = { cardId: card.cardId, setId: card.setId, language: card.language, variantId,
    variantStatus: variantId ? 'assigned' : 'unassigned', condition: text(options.condition, 'Raw condition', 64),
    grade: normalizedGrade(options.grade), quantity: integer(options.quantity ?? 1, 'Quantity', MODEL_LIMITS.quantity, 1) };
  const key = holdingKey(holding);
  const index = next.holdings.findIndex((entry) => entry.key === key);
  if (index < 0) next.holdings.push({ key, ...holding });
  else next.holdings[index] = { ...next.holdings[index], quantity: integer(next.holdings[index].quantity + holding.quantity, 'Quantity', MODEL_LIMITS.quantity, 1) };
  return validateBinder(next);
}

export function updateQuantity(binder, key, quantity) {
  const next = validateBinder(binder);
  integer(quantity, 'Quantity', MODEL_LIMITS.quantity);
  const index = next.holdings.findIndex((holding) => holding.key === key);
  if (index < 0) fail('This holding no longer exists.');
  if (!quantity) next.holdings.splice(index, 1);
  else next.holdings[index] = { ...next.holdings[index], quantity };
  return next;
}
export function setMaster(binder, enabled) {
  const next = validateBinder(binder);
  return { ...next, master: boolean(enabled, 'Master mode') };
}

export function binderProgress(binder) {
  const current = validateBinder(binder);
  const ownedPrintings = new Set(current.holdings.map((holding) => holding.cardId));
  const ownedVariants = new Set(current.holdings.filter((holding) => holding.variantId).map((holding) => `${holding.cardId}:${holding.variantId}`));
  const knownTotal = current.master ? current.checklist.cards.reduce((sum, card) => sum + card.variants.length, 0) : current.checklist.cards.length;
  const variantsKnown = current.checklist.cards.every((card) => card.variants.length > 0);
  const catalogueComplete = current.checklist.complete && (!current.master || variantsKnown);
  const total = catalogueComplete ? knownTotal : null;
  const owned = current.master ? ownedVariants.size : ownedPrintings.size;
  return { owned, total, knownTotal, copies: current.holdings.reduce((sum, holding) => sum + holding.quantity, 0),
    unassignedCopies: current.holdings.filter((holding) => !holding.variantId).reduce((sum, holding) => sum + holding.quantity, 0),
    catalogueComplete, complete: Boolean(catalogueComplete && total > 0 && owned === total), master: current.master };
}

function encodedSize(value) {
  let json;
  try { json = JSON.stringify(value); } catch { fail('Collection cannot be serialized.'); }
  if (new TextEncoder().encode(json).byteLength > MODEL_LIMITS.importBytes) fail('Collection exceeds the local size limit.');
  return json;
}
export function validateState(input) {
  encodedSize(input);
  keys(input, ['schemaVersion', 'scope', 'binders'], 'Collection');
  if (input.schemaVersion !== 1 || input.scope !== 'browser-local') fail('This is not a supported independent local collection.');
  const binders = list(input.binders, 'Binders', MODEL_LIMITS.binders).map(validateBinder);
  unique(binders.map((binder) => binder.id), 'Binders');
  validateCatalogueIdentities(binders.flatMap((binder) => binder.checklist.cards), binders.map((binder) => binder.set).filter(Boolean));
  const result = { schemaVersion: 1, scope: 'browser-local', binders };
  encodedSize(result);
  return result;
}
export function exportCollection(state) { return JSON.stringify(validateState(state)); }
export function importCollection(json) {
  if (typeof json !== 'string' || new TextEncoder().encode(json).byteLength > MODEL_LIMITS.importBytes) fail('Collection import exceeds the local size limit.');
  let parsed;
  try { parsed = JSON.parse(json); } catch { fail('Collection import is not valid JSON.'); }
  return validateState(parsed);
}
