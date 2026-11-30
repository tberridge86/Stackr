import { searchLocalPokemonCards } from './cardSearch';
import type { LocalOcrRegionText } from './localOcrCardMatcher';
import { toScanResultNavigationCard, type ScanResultNavigationCard } from './scanNavigationSerialization';

export const COLLECTOR_SCAN_LANGUAGES = [
  { code: 'en', label: 'English', shortLabel: 'EN', script: 'Latin' },
  { code: 'ja', label: 'Japanese', shortLabel: '日本語', script: 'Japanese' },
  { code: 'zh-cn', label: 'Simplified Chinese', shortLabel: '简体', script: 'Chinese' },
  { code: 'zh-tw', label: 'Traditional Chinese (Taiwan)', shortLabel: '繁體', script: 'Chinese' },
  { code: 'ko', label: 'Korean', shortLabel: '한국어', script: 'Korean' },
] as const;
export type CollectorScanLanguage = typeof COLLECTOR_SCAN_LANGUAGES[number]['code'];

export const COLLECTOR_OCR_QUERY_LIMIT = 30;
export const COLLECTOR_OCR_MAX_QUERIES = 3;
export const COLLECTOR_OCR_DEADLINE_MS = 8_000;
export const COLLECTOR_OCR_PROVIDER = 'catalogue-ocr-review';

type CatalogueRow = Record<string, any>;
type CatalogueSearch = (query: string, options: {
  language: CollectorScanLanguage;
  limit: number;
  signal: AbortSignal;
  onCanonicalResults: (rows: CatalogueRow[]) => void;
}) => Promise<CatalogueRow[]>;

type PrintedNumber = { number: string; total: string | null; query: string };
export type CollectorOcrQueryPlan = {
  queries: string[];
  name: string;
  printed: PrintedNumber | null;
  text: string;
};
export type CollectorOcrSearchResult = {
  status: 'review_required' | 'no_text' | 'no_candidates' | 'unavailable' | 'timed_out';
  cards: ScanResultNavigationCard[];
  language: CollectorScanLanguage;
  queries: string[];
  queryCount: number;
  partial: boolean;
  reviewRequired: true;
};

function normalise(value: unknown) {
  return String(value ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim();
}

function normaliseNumber(value: unknown) {
  return normalise(value).toUpperCase().replace(/\s+/g, '').replace(/(^|[A-Z-])0+(?=\d)/g, '$1');
}

function exactLanguage(value: unknown): CollectorScanLanguage | null {
  const language = normalise(value).toLowerCase();
  if (language === 'zh-hans' || language === 'zh-hans-cn') return 'zh-cn';
  if (language === 'zh-hant' || language === 'zh-hant-tw') return 'zh-tw';
  return COLLECTOR_SCAN_LANGUAGES.some((entry) => entry.code === language)
    ? language as CollectorScanLanguage : null;
}

export function buildCollectorOcrQueryPlan(regions: LocalOcrRegionText[]): CollectorOcrQueryPlan {
  const text = regions.map((region) => normalise(region.text)).filter(Boolean).join('\n');
  const numberRegions = regions.filter((region) => ['collector-number', 'set-code', 'copyright'].includes(region.role));
  // Keep prefixes: TG19/TG30 and 19/30 are different collector identities.
  const fraction = numberRegions.map((region) => normalise(region.text)
    .match(/\b([A-Z]{0,5}\d{1,4})\s*[/⁄∕]\s*([A-Z]{0,5}\d{1,4})\b/i)).find(Boolean);
  const printed = fraction ? {
    number: normaliseNumber(fraction[1]), total: normaliseNumber(fraction[2]),
    query: `${fraction[1]}/${fraction[2]}`,
  } : null;
  const name = regions.filter((region) => region.role === 'name')
    .flatMap((region) => region.text.split(/\r?\n/))
    .map((line) => normalise(line).replace(/\bHP\s*\d+\b|\b\d+\s*HP\b/gi, '')
      .replace(/\b(?:BASIC|STAGE\s*\d+)\b/gi, '').trim())
    .find((line) => line.length >= 2 && line.length <= 80 && /\p{L}/u.test(line)) ?? '';
  const setText = regions.filter((region) => region.role === 'set-code').map((region) => normalise(region.text)).join(' ');
  const setCode = [...setText.matchAll(/\b([A-Z]{1,4}\d{0,3}[A-Z]?)\b/g)]
    .map((match) => match[1]).find((value) => value.length >= 2 && !/^(HP|NO|ILL|TM|GX|EX|V|BASIC)$/.test(value)) ?? '';
  const queries = [
    printed && setCode ? `${setCode} ${printed.query}` : '',
    printed && name ? `${name} ${printed.query}` : '',
    name,
    printed?.query ?? '',
  ].filter((value, index, all) => value.length >= 2 && all.indexOf(value) === index).slice(0, COLLECTOR_OCR_MAX_QUERIES);
  return { queries, name, printed, text };
}

function candidateRank(row: CatalogueRow, plan: CollectorOcrQueryPlan) {
  const names = [row.name, row.raw_data?.local_name, row.raw_data?.english_display_name]
    .map((value) => normalise(value).toLowerCase()).filter(Boolean);
  const scannedName = normalise(plan.name).toLowerCase();
  return (plan.printed && normaliseNumber(row.number) === plan.printed.number ? 2 : 0)
    + (scannedName && names.some((name) => scannedName.includes(name) || name.includes(scannedName)) ? 1 : 0);
}

function reviewCandidates(rows: CatalogueRow[], language: CollectorScanLanguage, plan: CollectorOcrQueryPlan) {
  return rows.filter((row) => {
    const canonical = row.raw_data?.stackr;
    if (canonical?.canonical !== true || canonical.cardId !== row.id || !row.set_id) return false;
    if (exactLanguage(row.language ?? row.raw_data?.language) !== language) return false;
    if (plan.printed && normaliseNumber(row.number) !== plan.printed.number) return false;
    const total = row.raw_data?.set?.printedTotal ?? row.set_printed_total;
    if (plan.printed?.total && total != null && normaliseNumber(total) !== plan.printed.total) return false;
    return true;
  }).sort((left, right) => candidateRank(right, plan) - candidateRank(left, plan))
    .slice(0, 3).map((row) => ({
      ...toScanResultNavigationCard(row),
      language,
      // Preserve canonical printing/variant facts across review. A catalogue's
      // default variant is not evidence of the physical card's finish.
      raw_data: {
        ...toScanResultNavigationCard(row).raw_data,
        language,
        local_name: row.raw_data.local_name,
        english_display_name: row.raw_data.english_display_name,
        stackr: {
          canonical: true,
          cardId: row.raw_data.stackr.cardId,
          catalogueVersionId: row.raw_data.stackr.catalogueVersionId,
          defaultVariantId: row.raw_data.stackr.defaultVariantId,
          variants: row.raw_data.stackr.variants,
        },
      },
      scan_provider: COLLECTOR_OCR_PROVIDER,
      scan_confidence: null,
      scan_visual_similarity: null,
      scan_final_score: null,
    }));
}

function cancelled() {
  const error = new Error('Scan cancelled.');
  error.name = 'AbortError';
  return error;
}

/** Text retrieval returns candidates to review, never an accepted printing or a holding. */
export async function searchCollectorOcrCandidates(
  regions: LocalOcrRegionText[],
  language: CollectorScanLanguage,
  options: { signal?: AbortSignal; deadlineMs?: number; search?: CatalogueSearch } = {},
): Promise<CollectorOcrSearchResult> {
  if (options.signal?.aborted) throw cancelled();
  const plan = buildCollectorOcrQueryPlan(regions);
  const base = { language, queries: plan.queries, queryCount: 0, partial: false, reviewRequired: true as const };
  if (!plan.queries.length) return { ...base, status: 'no_text', cards: [] };
  const controller = new AbortController();
  const rows = new Map<string, CatalogueRow>();
  let queryCount = 0;
  let failed = false;
  let deadlineReached = false;
  let rejectStop: (error: Error) => void = () => {};
  const stopped = new Promise<never>((_resolve, reject) => { rejectStop = reject; });
  const onAbort = () => { controller.abort(); rejectStop(cancelled()); };
  options.signal?.addEventListener('abort', onAbort, { once: true });
  const deadline = setTimeout(() => {
    deadlineReached = true;
    controller.abort();
    rejectStop(new Error('Catalogue lookup timed out.'));
  }, Math.max(1, options.deadlineMs ?? COLLECTOR_OCR_DEADLINE_MS));
  const search = options.search ?? searchLocalPokemonCards;
  const remember = (matches: CatalogueRow[]) => {
    if (controller.signal.aborted) return;
    // Enforce the page budget even if a transport violates its requested limit.
    for (const row of matches.slice(0, COLLECTOR_OCR_QUERY_LIMIT)) {
      if (row?.id) rows.set(row.id, row);
    }
  };
  try {
    for (const query of plan.queries) {
      queryCount += 1;
      try {
        const found = await Promise.race([search(query, {
          language, limit: COLLECTOR_OCR_QUERY_LIMIT, signal: controller.signal,
          onCanonicalResults: remember,
        }), stopped]);
        if (options.signal?.aborted) throw cancelled();
        remember(found);
      } catch (error) {
        if (options.signal?.aborted) throw cancelled();
        failed = true;
        if (deadlineReached) break;
      }
      if (reviewCandidates([...rows.values()], language, plan).length >= 3) break;
    }
    const cards = reviewCandidates([...rows.values()], language, plan);
    return { ...base, cards, queryCount, partial: failed,
      status: cards.length ? 'review_required' : deadlineReached ? 'timed_out' : failed ? 'unavailable' : 'no_candidates' };
  } finally {
    clearTimeout(deadline);
    options.signal?.removeEventListener('abort', onAbort);
    controller.abort();
  }
}
