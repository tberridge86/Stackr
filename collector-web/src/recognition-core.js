/* eslint-disable no-var, no-unused-vars */
// Generated from unchanged StackR recognition rules. Run scripts/build-recognition.mjs; do not edit.

// lib/collectorOcrSearch.ts
import { searchLocalPokemonCards } from "./catalogue-search.js";

// lib/scanNavigationSerialization.ts
function toScanResultNavigationCard(row) {
  const raw = row.raw_data ?? {};
  const set = raw.set ?? row.set ?? {};
  const images = raw.images ?? {};
  const externalIds = row.external_ids && typeof row.external_ids === "object" ? row.external_ids : raw.external_ids && typeof raw.external_ids === "object" ? raw.external_ids : null;
  return {
    id: String(row.id),
    name: String(row.name ?? raw.name ?? "Unknown card"),
    number: String(row.number ?? raw.number ?? ""),
    set_id: String(row.set_id ?? set.id ?? ""),
    set_name: String(row.set_name ?? set.name ?? row.set_id ?? "Unknown set"),
    set_printed_total: set.printedTotal ?? set.total ?? row.set_printed_total ?? null,
    series: String(row.series ?? set.series ?? ""),
    rarity: String(row.rarity ?? raw.rarity ?? ""),
    image_small: String(row.image_small ?? images.small ?? row.image_large ?? images.large ?? ""),
    image_large: row.image_large ?? images.large ?? row.image_small ?? images.small ?? null,
    raw_data: {
      images,
      set,
      rarity: raw.rarity,
      subtypes: raw.subtypes,
      tcgplayer: raw.tcgplayer
    },
    external_ids: externalIds,
    language: row.language ?? raw.language ?? null,
    release_date: String(row.release_date ?? set.releaseDate ?? set.release_date ?? ""),
    scan_provider: row.scan_provider ?? raw.scan_provider ?? null,
    scan_confidence: row.scan_confidence ?? raw.scan_confidence ?? null,
    scan_visual_similarity: row.scan_visual_similarity ?? raw.scan_visual_similarity ?? null,
    scan_final_score: row.scan_final_score ?? raw.scan_final_score ?? null
  };
}

// lib/collectorOcrSearch.ts
var COLLECTOR_SCAN_LANGUAGES = [
  { code: "en", label: "English", shortLabel: "EN", script: "Latin" },
  { code: "ja", label: "Japanese", shortLabel: "日本語", script: "Japanese" },
  { code: "zh-cn", label: "Simplified Chinese", shortLabel: "简体", script: "Chinese" },
  { code: "zh-tw", label: "Traditional Chinese (Taiwan)", shortLabel: "繁體", script: "Chinese" },
  { code: "ko", label: "Korean", shortLabel: "한국어", script: "Korean" }
];
var COLLECTOR_OCR_QUERY_LIMIT = 30;
var COLLECTOR_OCR_MAX_QUERIES = 3;
var COLLECTOR_OCR_DEADLINE_MS = 8e3;
var COLLECTOR_OCR_PROVIDER = "catalogue-ocr-review";
function normalise(value) {
  return String(value ?? "").normalize("NFKC").replace(/\s+/g, " ").trim();
}
function normaliseNumber(value) {
  return normalise(value).toUpperCase().replace(/\s+/g, "").replace(/(^|[A-Z-])0+(?=\d)/g, "$1");
}
function exactLanguage(value) {
  const language = normalise(value).toLowerCase();
  if (language === "zh-hans" || language === "zh-hans-cn") return "zh-cn";
  if (language === "zh-hant" || language === "zh-hant-tw") return "zh-tw";
  return COLLECTOR_SCAN_LANGUAGES.some((entry) => entry.code === language) ? language : null;
}
function buildCollectorOcrQueryPlan(regions) {
  const text = regions.map((region) => normalise(region.text)).filter(Boolean).join("\n");
  const numberRegions = regions.filter((region) => ["collector-number", "set-code", "copyright"].includes(region.role));
  const fraction = numberRegions.map((region) => normalise(region.text).match(/\b([A-Z]{0,5}\d{1,4})\s*[/⁄∕]\s*([A-Z]{0,5}\d{1,4})\b/i)).find(Boolean);
  const printed = fraction ? {
    number: normaliseNumber(fraction[1]),
    total: normaliseNumber(fraction[2]),
    query: `${fraction[1]}/${fraction[2]}`
  } : null;
  const name = regions.filter((region) => region.role === "name").flatMap((region) => region.text.split(/\r?\n/)).map((line) => normalise(line).replace(/\bHP\s*\d+\b|\b\d+\s*HP\b/gi, "").replace(/\b(?:BASIC|STAGE\s*\d+)\b/gi, "").trim()).find((line) => line.length >= 1 && line.length <= 80 && /\p{L}/u.test(line)) ?? "";
  const setText = regions.filter((region) => region.role === "set-code").map((region) => normalise(region.text)).join(" ");
  const setCode = [...setText.matchAll(/\b([A-Z]{1,4}\d{0,3}[A-Z]?)\b/g)].map((match) => match[1]).find((value) => value.length >= 2 && !/^(HP|NO|ILL|TM|GX|EX|V|BASIC)$/.test(value)) ?? "";
  const queries = [
    printed && setCode ? `${setCode} ${printed.query}` : "",
    printed && name ? `${name} ${printed.query}` : "",
    name,
    printed?.query ?? ""
  ].filter((value, index, all) => value.length >= 2 && all.indexOf(value) === index).slice(0, COLLECTOR_OCR_MAX_QUERIES);
  return { queries, name, printed, text };
}
function comparableName(value) {
  return typeof value === "string" ? normalise(value).toLowerCase().replace(/[\p{P}\p{Z}\p{Cf}\s]/gu, "") : "";
}
var CARD_CLASS_SUFFIX = /^(.*?)(?:vmax|vstar|lv\.?x|break|gx|ex|v)$/iu;
var CARD_CLASS_ONLY = /^(?:vmax|vstar|lvx|break|gx|ex|v)$/u;
function candidateNameRank(row, scanned) {
  const scannedName = comparableName(scanned);
  if (!scannedName || CARD_CLASS_ONLY.test(scannedName)) return 0;
  const names = [
    row.name,
    row.local_name,
    row.original_name,
    row.english_display_name,
    row.raw_data?.name,
    row.raw_data?.local_name,
    row.raw_data?.original_name,
    row.raw_data?.english_display_name
  ];
  if (names.some((name) => comparableName(name) === scannedName)) return 2;
  return names.some((name) => {
    const base = typeof name === "string" ? normalise(name).match(CARD_CLASS_SUFFIX)?.[1] : "";
    return base && !/\p{Script=Latin}$/u.test(base) && comparableName(base) === scannedName;
  }) ? 1 : 0;
}
function candidateRank(row, plan) {
  return (plan.printed && normaliseNumber(row.number) === plan.printed.number ? 2 : 0) + candidateNameRank(row, plan.name);
}
function reviewCandidates(rows, language, plan) {
  return rows.filter((row) => {
    const canonical = row.raw_data?.stackr;
    if (canonical?.canonical !== true || canonical.cardId !== row.id || !row.set_id) return false;
    if (exactLanguage(row.language ?? row.raw_data?.language) !== language) return false;
    if (plan.printed && normaliseNumber(row.number) !== plan.printed.number) return false;
    const total = row.raw_data?.set?.printedTotal ?? row.set_printed_total;
    if (plan.printed?.total && total != null && normaliseNumber(total) !== plan.printed.total) return false;
    if (plan.name && candidateNameRank(row, plan.name) === 0) return false;
    return true;
  }).sort((left, right) => candidateRank(right, plan) - candidateRank(left, plan)).slice(0, 3).map((row) => ({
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
        variants: row.raw_data.stackr.variants
      }
    },
    scan_provider: COLLECTOR_OCR_PROVIDER,
    scan_confidence: null,
    scan_visual_similarity: null,
    scan_final_score: null
  }));
}
function cancelled() {
  const error = new Error("Scan cancelled.");
  error.name = "AbortError";
  return error;
}
async function searchCollectorOcrCandidates(regions, language, options = {}) {
  if (options.signal?.aborted) throw cancelled();
  const plan = buildCollectorOcrQueryPlan(regions);
  const base = { language, queries: plan.queries, queryCount: 0, partial: false, reviewRequired: true };
  if (!plan.queries.length) return { ...base, status: "no_text", cards: [] };
  const controller = new AbortController();
  const rows = /* @__PURE__ */ new Map();
  let queryCount = 0;
  let failed = false;
  let deadlineReached = false;
  let rejectStop = () => {
  };
  const stopped = new Promise((_resolve, reject) => {
    rejectStop = reject;
  });
  const onAbort = () => {
    controller.abort();
    rejectStop(cancelled());
  };
  options.signal?.addEventListener("abort", onAbort, { once: true });
  const deadline = setTimeout(() => {
    deadlineReached = true;
    controller.abort();
    rejectStop(new Error("Catalogue lookup timed out."));
  }, Math.max(1, options.deadlineMs ?? COLLECTOR_OCR_DEADLINE_MS));
  const search = options.search ?? searchLocalPokemonCards;
  const remember = (matches) => {
    if (controller.signal.aborted) return;
    for (const row of matches.slice(0, COLLECTOR_OCR_QUERY_LIMIT)) {
      if (row?.id) rows.set(row.id, row);
    }
  };
  try {
    for (const query of plan.queries) {
      queryCount += 1;
      try {
        const found = await Promise.race([search(query, {
          language,
          limit: COLLECTOR_OCR_QUERY_LIMIT,
          signal: controller.signal,
          onCanonicalResults: remember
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
    return {
      ...base,
      cards,
      queryCount,
      partial: failed,
      status: cards.length ? "review_required" : deadlineReached ? "timed_out" : failed ? "unavailable" : "no_candidates"
    };
  } finally {
    clearTimeout(deadline);
    options.signal?.removeEventListener("abort", onAbort);
    controller.abort();
  }
}
export {
  COLLECTOR_OCR_DEADLINE_MS,
  COLLECTOR_OCR_MAX_QUERIES,
  COLLECTOR_OCR_PROVIDER,
  COLLECTOR_OCR_QUERY_LIMIT,
  COLLECTOR_SCAN_LANGUAGES,
  buildCollectorOcrQueryPlan,
  searchCollectorOcrCandidates
};
