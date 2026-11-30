import type { StackrCardPrice, StackrCardVariant } from './stackrApiV1';
import type { fetchStackrPrice } from './stackrDomainAdapter';

export type ScanValuationCard = {
  id: string;
  set_id: string;
  number: string;
  language?: string | null;
  raw_data?: unknown;
};
type ScanVariant = Pick<StackrCardVariant,
  'variantId' | 'canonicalId' | 'variantCode' | 'variantLabel' | 'finishCode' | 'finishLabel'>;
export type ScanValuationIdentity = {
  cardId: string;
  setId: string;
  language: string;
  number: string;
  variants: ScanVariant[];
};
export type ScanValuationSelection = { variantId: string; condition: string };
export type ScanValuationDisplay = {
  state: 'priced' | 'stale' | 'unavailable';
  amount: number | null;
  low: number | null;
  high: number | null;
  title: string;
  detail: string;
  source: string | null;
  observedAt: string | null;
  calculatedAt: string | null;
  calculatedLabel?: string;
  fx: string | null;
};
export const SCAN_VALUATION_CONDITIONS = [
  { code: 'raw_near_mint', label: 'Near mint' },
  { code: 'raw_lightly_played', label: 'Lightly played' },
  { code: 'raw_moderately_played', label: 'Moderately played' },
  { code: 'raw_heavily_played', label: 'Heavily played' },
  { code: 'raw_damaged', label: 'Damaged' },
] as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const clean = (value: unknown) => typeof value === 'string' ? value.normalize('NFKC').trim() : '';
const part = (value: unknown) => clean(value).toLowerCase().replace(/\|/g, ' ').replace(/\s+/g, ' ');

function language(value: unknown): string | null {
  const code = part(value).replace(/_/g, '-');
  if (['en', 'ja', 'ko', 'zh-cn', 'zh-tw'].includes(code)) return code;
  if (code === 'zh-hans' || code === 'zh-hans-cn') return 'zh-cn';
  if (code === 'zh-hant' || code === 'zh-hant-tw') return 'zh-tw';
  return null;
}

// Match the canonical pricing key's number normalization without dropping a
// printed prefix (TG19, GG01, etc.) or substituting a translated card identity.
function collectorNumber(value: unknown) {
  return part(value).replace(/^#/, '').replace(/\s+/g, '').split('/').map((segment) => {
    const number = segment.replace(/[^a-z0-9-]/g, '');
    return /^\d+$/.test(number) ? number.replace(/^0+/, '') || '0' : number;
  }).join('/');
}

function edition(variantCode: string) {
  if (/1st|first[\s_-]?edition/i.test(variantCode)) return 'first_edition';
  if (/shadowless/i.test(variantCode)) return 'shadowless';
  if (/unlimited/i.test(variantCode)) return 'unlimited';
  if (/promo/i.test(variantCode)) return 'promotional';
  return 'modern';
}

/** Only published canonical choices are eligible. A catalogue default, rarity
 * or OCR match is not an assertion of the physical card's finish. */
export function getScanValuationIdentity(card: ScanValuationCard): ScanValuationIdentity | null {
  const raw = object(card.raw_data);
  const facts = object(raw.stackr);
  const cardLanguage = language(card.language);
  if (!UUID.test(card.id) || !UUID.test(card.set_id) || !collectorNumber(card.number)
    || !cardLanguage || (raw.language != null && language(raw.language) !== cardLanguage)
    || facts.canonical !== true || facts.cardId !== card.id || !Array.isArray(facts.variants)) return null;
  const variants: ScanVariant[] = [];
  const seen = new Set<string>();
  for (const entry of facts.variants) {
    const item = object(entry);
    const variantId = clean(item.variantId);
    const canonicalId = clean(item.canonicalId);
    const variantCode = clean(item.variantCode);
    const finishCode = clean(item.finishCode) || null;
    // Unknown/default without finish evidence cannot be confirmed as non-holo.
    const knownFinish = finishCode && !/unknown|unspecified|^default$|^standard$/i.test(finishCode);
    if (!UUID.test(variantId) || !canonicalId || !variantCode || !knownFinish) continue;
    if (seen.has(variantId.toLowerCase())) return null;
    seen.add(variantId.toLowerCase());
    variants.push({ variantId, canonicalId, variantCode, finishCode,
      variantLabel: clean(item.variantLabel) || null, finishLabel: clean(item.finishLabel) || null });
  }
  if (!variants.length || variants.length > 50) return null;
  return { cardId: card.id, setId: card.set_id, language: cardLanguage, number: card.number, variants };
}

export function createScanValuationRequest(identity: ScanValuationIdentity, selection: ScanValuationSelection) {
  const variant = identity.variants.find((item) => item.variantId === selection.variantId);
  if (!variant || !SCAN_VALUATION_CONDITIONS.some((item) => item.code === selection.condition)) return null;
  const options: Parameters<typeof fetchStackrPrice>[1] = {
    language: identity.language, setId: identity.setId,
    // UUID selects one canonical finish/edition even when several share a label.
    variant: variant.variantId, ...(variant.finishCode ? { finish: variant.finishCode } : {}),
    condition: selection.condition, productType: 'raw_card', currency: 'GBP',
  };
  return { reference: identity.cardId, options };
}

function unavailable(detail: string): ScanValuationDisplay {
  return { state: 'unavailable', amount: null, low: null, high: null, title: 'No reliable price yet',
    detail, source: null, observedAt: null, calculatedAt: null, fx: null };
}
function positive(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}
function validDate(value: unknown, now: number) {
  const text = clean(value);
  const timestamp = Date.parse(text);
  return Number.isFinite(timestamp) && timestamp <= now + 5 * 60_000 ? text : null;
}
function exactIdentityKey(key: string, identity: ScanValuationIdentity, variant: ScanVariant, condition: string) {
  const fields = key.split('|');
  return fields.length === 12 && fields[0] === 'raw_card'
    && language(fields[1]) === identity.language && fields[2] === part(identity.setId)
    && fields[3] === collectorNumber(identity.number) && fields[4] === part(variant.variantCode)
    && Boolean(variant.finishCode) && fields[5] === part(variant.finishCode)
    && fields[6] === edition(variant.variantCode)
    && fields[7] === '_' && fields[8] === '_' && fields[9] === condition
    && fields[10] === '_' && fields[11] === '_';
}
function isScopedCachedTcgdex(price: StackrCardPrice, condition: string) {
  // This server response is documented as exact-variant raw NM only. The
  // client-side legacy adapter has no such evidence and is never accepted.
  return condition === 'raw_near_mint' && price.quoteScope === 'exact_variant'
    && price.estimateVersion === 'legacy-market-snapshot-v1'
    && price.status === 'legacy_cached_market_estimate' && price.priceType === 'legacy_cached_market_estimate'
    && price.primarySource === 'tcgdex'
    && price.sourceBreakdown.some((source) => source.sourceId === 'tcgdex'
      && source.sourceType === 'legacy_cached_market_snapshot');
}
const SOURCE_LABELS: Record<string, string> = {
  tcgdex: 'TCGdex', tcgplayer: 'TCGplayer', cardmarket: 'Cardmarket',
  poketrace_sold: 'PokeTrace sales', ebay_sold: 'eBay sales', ebay_active: 'eBay listings',
  manual_verified_comp: 'Reviewed comparable sales', manual_verified_import: 'Reviewed sale import',
  existing_stackr_source: 'Stored StackR evidence',
};

/** Revalidate the returned canonical facts; an echoed card/variant ID alone
 * cannot turn a general estimate into a quote for this physical version. */
export function presentScanValuation(identity: ScanValuationIdentity, selection: ScanValuationSelection,
  result: Awaited<ReturnType<typeof fetchStackrPrice>>, now = Date.now()): ScanValuationDisplay {
  const variant = identity.variants.find((item) => item.variantId === selection.variantId);
  if (!variant || !createScanValuationRequest(identity, selection)) return unavailable('Choose the physical version and condition first.');
  if (!result) return unavailable('No exact price is available for this language, version and condition. You can still add the card to your collection.');
  const { price, resolved } = result;
  const currentVariant = resolved.card.variants.find((item) => item.variantId === selection.variantId);
  if (resolved.card.cardId !== identity.cardId || resolved.card.set.setId !== identity.setId
    || language(resolved.card.languageCode) !== identity.language
    || collectorNumber(resolved.card.collectorNumber.value) !== collectorNumber(identity.number)
    || resolved.variantId !== selection.variantId || price.variantId !== selection.variantId
    || !currentVariant || currentVariant.canonicalId !== variant.canonicalId
    || currentVariant.variantCode !== variant.variantCode || currentVariant.finishCode !== variant.finishCode
    || price.productType !== 'raw_card' || price.currency !== 'GBP') {
    return unavailable('The price response did not match the selected card and physical version.');
  }
  if (price.fallbackEstimate != null || price.quoteScope === 'printing_level' || price.priceBasis === 'general'
    || price.estimateVersion === 'legacy-read-adapter-v1' || /baseline/i.test(price.estimateVersion)
    || price.status === 'unavailable' || price.priceType === 'unavailable') {
    return unavailable('No exact price is available for this version and condition. A general or lookalike price has not been substituted.');
  }
  const cached = isScopedCachedTcgdex(price, selection.condition);
  if (price.identityKey != null ? !exactIdentityKey(price.identityKey, identity, variant, selection.condition) : !cached) {
    return unavailable('The available quote does not establish the selected condition and exact printing.');
  }
  const amount = positive(price.estimates.central);
  const calculatedAt = validDate(price.calculatedAt, now);
  const sources = [...new Set(price.sourceBreakdown.map((entry) => clean(entry.sourceId ?? entry.source ?? entry.provider)).filter(Boolean))];
  if (amount == null || !calculatedAt || !sources.length || sources.some((source) => /baseline/i.test(source))) {
    return unavailable('A positive price with a dated, identified source is not available for this card.');
  }
  const expiry = Date.parse(price.staleAfter ?? '');
  const stale = ['stale', 'expired'].includes(price.freshness) || (Number.isFinite(expiry) && expiry <= now);
  const asking = price.priceType === 'asking_price_indication';
  const soldEstimate = ['recent_sold_value', 'recent_sold_market_estimate', 'thin_sold_value'].includes(price.priceType);
  const condition = SCAN_VALUATION_CONDITIONS.find((item) => item.code === selection.condition)!.label;
  const title = asking ? 'Asking price indication' : cached ? 'Cached near-mint estimate' : soldEstimate ? 'Sales-based estimate' : 'Market estimate';
  const low = positive(price.estimates.low);
  const high = positive(price.estimates.high);
  const basis = price.priceBasis === 'item_price_excludes_shipping' || price.priceBasis === 'asking_price_excludes_shipping'
    ? 'Postage is excluded.' : price.priceBasis === 'normalised_delivered_price_gbp'
      ? 'Includes the recorded delivery cost.' : 'Postage treatment is not supplied.';
  return {
    state: stale ? 'stale' : 'priced', amount,
    low: low != null && low <= amount ? low : null,
    high: high != null && high >= amount ? high : null,
    title: stale ? `Stale ${title.toLowerCase()}` : title,
    detail: `${variant.variantLabel ?? variant.finishLabel ?? variant.variantCode} · ${condition}, ungraded. ${stale ? 'This stored quote is out of date. ' : price.freshness !== 'fresh' ? 'Freshness is not independently verified. ' : ''}${asking ? 'These are asking prices, not confirmed sales. ' : 'This is an estimate, not a guaranteed selling price. '}${basis} The source observation date is not supplied.`,
    source: sources.map((source) => SOURCE_LABELS[source] ?? source.replace(/_/g, ' ')).join(' · '),
    observedAt: null, calculatedAt, calculatedLabel: cached ? 'Stored estimate dated' : 'Estimate calculated',
    fx: 'GBP quote; original currency and dated exchange-rate details are not supplied.',
  };
}
