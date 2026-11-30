import { normalizeCard } from './model.js';

const LANGUAGES = new Set(['en', 'ja', 'zh-cn', 'zh-tw', 'ko']);
// The public backend is currently slow even for five rows. Stay below the
// shared matcher's thirty-row ceiling; do not expand into a catalogue sync.
export const CATALOGUE_SEARCH_PAGE_LIMIT = 5;

/** A real canonical API DTO becomes the same row shape consumed by the native matcher. */
export function toRecognitionRow(dto) {
  const card = normalizeCard(dto);
  const printedTotal = dto?.set?.printedTotal;
  const knownPrintedTotal = Number.isInteger(printedTotal) && printedTotal > 0 ? printedTotal : null;
  const set = {
    id: card.setId,
    name: card.setName,
    set_code: card.setCode,
    ...(knownPrintedTotal == null ? {} : { printedTotal: knownPrintedTotal }),
  };
  return {
    id: card.cardId,
    set_id: card.setId,
    name: card.nativeName || card.name,
    local_name: card.nativeName || card.name,
    english_display_name: card.englishName || undefined,
    number: card.number,
    language: card.language,
    set_name: card.setName,
    set_printed_total: knownPrintedTotal,
    image_small: card.imageUrl || '',
    image_large: card.imageUrl || null,
    rarity: dto?.rarity?.label || dto?.rarity?.code || '',
    raw_data: {
      language: card.language,
      local_name: card.nativeName || card.name,
      english_display_name: card.englishName || undefined,
      set,
      images: card.imageUrl ? { small: card.imageUrl } : {},
      stackr: {
        canonical: true,
        cardId: card.cardId,
        catalogueVersionId: card.catalogueVersionId,
        defaultVariantId: card.defaultVariantId,
        // Keep the API's asset-permission/variant evidence after validation so
        // downstream review can validate artwork again; URLs alone are not proof.
        variants: dto.variants,
      },
    },
  };
}

/** Public catalogue reads only; no image uploads, model calls or catalogue synchronization. */
export async function searchLocalPokemonCards(query, options = {}) {
  if (!LANGUAGES.has(options.language)) throw new Error('Choose an exact card language.');
  const text = String(query || '').trim();
  if (!text || text.length > 120) throw new Error('The catalogue query is empty or too long.');
  const requested = Number.isInteger(options.limit) ? options.limit : CATALOGUE_SEARCH_PAGE_LIMIT;
  const limit = Math.max(1, Math.min(requested, CATALOGUE_SEARCH_PAGE_LIMIT));
  const params = new URLSearchParams({ q: text, language: options.language, limit: String(limit) });
  const response = await fetch(`/api/catalogue/search?${params}`, {
    // The private Site needs its own same-origin cookie. Its fixed Worker
    // forwards neither that cookie nor any authorization to the public API.
    method: 'GET', credentials: 'same-origin', signal: options.signal,
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) throw new Error(`Catalogue unavailable (${response.status}).`);
  const body = await response.json();
  if (!Array.isArray(body?.data?.results)) throw new Error('The catalogue returned an invalid search response.');
  const cards = [];
  let rejected = 0;
  for (const item of body.data.results.slice(0, limit)) {
    if (item?.type !== 'card') continue;
    try { cards.push(toRecognitionRow(item.card)); } catch { rejected += 1; }
  }
  if (options.signal?.aborted) throw new DOMException('Scan cancelled.', 'AbortError');
  options.onCanonicalResults?.(cards);
  // Keep any valid candidates as partial evidence, but do not present malformed
  // canonical records as a successful empty catalogue search.
  if (rejected) throw new Error('Some catalogue records lacked a valid canonical printing identity.');
  return cards;
}
