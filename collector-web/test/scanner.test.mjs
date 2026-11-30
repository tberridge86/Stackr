import assert from 'node:assert/strict';
import { readFile, mkdtemp, mkdir, copyFile, symlink, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { findCandidates, readCardPhoto, extractEditableFields, OCR_ENGINE, OCR_LIMITS, WEB_CATALOGUE_DEADLINE_MS } from '../src/scanner.js';
import { searchLocalPokemonCards, toRecognitionRow } from '../src/catalogue-search.js';
import { searchCollectorOcrCandidates, COLLECTOR_OCR_QUERY_LIMIT, COLLECTOR_OCR_MAX_QUERIES, COLLECTOR_OCR_DEADLINE_MS } from '../src/recognition-core.js';
import { normalizeCard } from '../src/model.js';

const project = fileURLToPath(new URL('../', import.meta.url));
const parentRepository = resolve(project, '..');
const repository = existsSync(resolve(parentRepository, 'lib/collectorOcrSearch.ts'))
  ? parentRepository : resolve(project, 'upstream');
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
function card(overrides = {}) {
  return {
    cardId: id(1), catalogueVersionId: id(2), game: 'pokemon', languageCode: 'en',
    set: { setId: id(3), setCode: 'ME1', nativeName: 'Example set', englishDisplayName: 'Example set', printedTotal: 165 },
    collectorNumber: { value: '025', prefix: null, suffix: null },
    names: { native: 'Pikachu', englishDisplay: 'Pikachu' },
    rarity: { code: 'common', label: 'Common' }, defaultVariantId: id(4),
    variants: [{ variantId: id(4), canonicalId: 'pokemon:en:example:025:normal',
      variantCode: 'normal', variantLabel: 'Normal', finishCode: 'normal', finishLabel: 'Normal',
      editionCode: 'unlimited', image: null }], ...overrides,
  };
}
function response(cards) {
  return new Response(JSON.stringify({ data: { results: cards.map((value) => ({ type: 'card', card: value })) } }), {
    headers: { 'Content-Type': 'application/json' },
  });
}
function globalValue(t, key, value) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  t.after(() => descriptor ? Object.defineProperty(globalThis, key, descriptor) : delete globalThis[key]);
}

test('the browser reuses the unchanged native source hashes and deterministic bundle', async () => {
  const receipt = JSON.parse(await readFile(new URL('../src/recognition-source.json', import.meta.url), 'utf8'));
  for (const source of receipt.sources) {
    const bytes = await readFile(resolve(repository, source.path));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), source.sha256, source.path);
  }
  const code = await readFile(new URL('../src/recognition-core.js', import.meta.url));
  assert.equal(createHash('sha256').update(code).digest('hex'), receipt.output.sha256);
  assert.match(execFileSync(process.execPath, [resolve(project, 'scripts/build-recognition.mjs'), '--check'], { cwd: project, encoding: 'utf8' }), /verified/);
  assert.doesNotMatch(code.toString(), /NativeModules|createClient|supabase|react-native/);
});

test('a standalone three-source snapshot reproduces the identical recognition bundle and receipt', async (t) => {
  const isolated = await mkdtemp(resolve(tmpdir(), 'stackr-recognition-export-'));
  t.after(() => rm(isolated, { recursive: true, force: true }));
  for (const directory of ['scripts', 'src', 'upstream/lib', 'node_modules']) await mkdir(resolve(isolated, directory), { recursive: true });
  await copyFile(resolve(project, 'scripts/build-recognition.mjs'), resolve(isolated, 'scripts/build-recognition.mjs'));
  for (const filename of ['recognition-core.js', 'recognition-source.json']) await copyFile(resolve(project, 'src', filename), resolve(isolated, 'src', filename));
  const receipt = JSON.parse(await readFile(resolve(project, 'src/recognition-source.json'), 'utf8'));
  for (const source of receipt.sources) await copyFile(resolve(repository, source.path), resolve(isolated, 'upstream', source.path));
  const require = createRequire(import.meta.url);
  await symlink(dirname(require.resolve('esbuild/package.json')), resolve(isolated, 'node_modules/esbuild'), 'dir');
  assert.match(execFileSync(process.execPath, [resolve(isolated, 'scripts/build-recognition.mjs'), '--check'], { cwd: isolated, encoding: 'utf8' }), /verified against 3 native source hashes/);
});

test('candidate retrieval makes only bounded canonical reads and preserves explicit review/printing facts', async (t) => {
  const calls = [];
  globalValue(t, 'fetch', async (url, options) => { calls.push({ url, options }); return response([card()]); });
  const result = await findCandidates({ name: 'Pikachu', number: '025/165', setCode: 'ME1', language: 'en' });
  assert.equal(result.status, 'review_required');
  assert.equal(result.reviewRequired, true);
  assert.equal(result.cards.length, 1);
  assert.equal(calls.length, 3);
  assert.deepEqual(result.queries, ['ME1 025/165', 'Pikachu 025/165', 'Pikachu']);
  assert.deepEqual(calls.map(({ url }) => new URL(url, 'https://collector.example').searchParams.get('q')), result.queries);
  for (const { url, options } of calls) {
    const parsed = new URL(url, 'https://collector.example');
    assert.equal(parsed.pathname, '/api/catalogue/search');
    assert.equal(parsed.searchParams.get('limit'), '5');
    assert.equal(parsed.searchParams.get('language'), 'en');
    assert.equal(options.method, 'GET');
    assert.equal(options.credentials, 'same-origin', 'the private Site cookie is not a StackR account credential');
    assert.equal(options.body, undefined);
    assert.equal(options.headers.Authorization, undefined);
  }
  const selected = result.cards[0];
  assert.equal(selected.id, id(1));
  assert.equal(selected.raw_data.stackr.catalogueVersionId, id(2));
  assert.equal(selected.raw_data.stackr.variants[0].editionCode, 'unlimited');
  assert.equal(selected.scan_confidence, null);
  assert.equal(selected.scan_final_score, null);
  assert.equal(selected.condition, undefined);
  assert.equal(selected.grade, undefined);
  assert.equal(selected.selectedVariantId, undefined);
});

test('exact languages and Chinese aliases survive the real API normalizer and native matcher', async (t) => {
  const tc = card({ languageCode: 'zh-Hant', names: { native: '皮卡丘', englishDisplay: 'Pikachu' } });
  globalValue(t, 'fetch', async () => response([card(), tc,
    card({ cardId: id(9), languageCode: 'zh-cn', names: tc.names })]));
  const result = await findCandidates({ name: '皮卡丘', number: '025/165', language: 'zh-tw' });
  assert.equal(result.cards.length, 1);
  assert.equal(result.cards[0].language, 'zh-tw');
  assert.equal(result.cards[0].raw_data.language, 'zh-tw');
  assert.equal(normalizeCard(result.cards[0]).language, 'zh-tw');
  await assert.rejects(findCandidates({ name: 'Pikachu', language: 'zh' }), /Choose/);
});

test('matching number never overrides a contradictory name fragment or set code', async (t) => {
  globalValue(t, 'fetch', async () => response([card({ names: { native: 'Mewtwo', englishDisplay: 'Mewtwo' } })]));
  assert.equal((await findCandidates({ name: 'Mew', number: '025/165', language: 'en' })).cards.length, 0);
  globalValue(t, 'fetch', async () => response([card()]));
  assert.equal((await findCandidates({ name: 'Pikachu', number: '025/165', setCode: 'SV3', language: 'en' })).cards.length, 0);
  assert.equal((await findCandidates({ name: 'Pikachu', number: '026', language: 'en' })).cards.length, 0);
  assert.equal((await findCandidates({ name: 'Pikachu', number: '25', language: 'en' })).cards.length, 1);
});

test('missing/invalid canonical identity is unavailable; valid partial evidence remains reviewable', async (t) => {
  globalValue(t, 'fetch', async () => response([card({ cardId: 'provider-name-025' })]));
  const invalid = await findCandidates({ name: 'Pikachu', number: '025/165', language: 'en' });
  assert.equal(invalid.status, 'unavailable');
  assert.equal(invalid.cards.length, 0);
  globalValue(t, 'fetch', async () => response([card(), card({ cardId: 'provider-name-025' })]));
  const partial = await findCandidates({ name: 'Pikachu', number: '025/165', language: 'en' });
  assert.equal(partial.status, 'review_required');
  assert.equal(partial.partial, true);
  assert.equal(partial.cards.length, 1);
});

test('approved artwork proof remains attached to canonical variants; missing totals stay unknown', async () => {
  const dto = card();
  dto.variants[0].image = { permissionStatus: 'approved', assetType: 'card_image',
    cardId: dto.cardId, setId: dto.set.setId, variantId: dto.defaultVariantId,
    deliveryUrl: 'https://assets.stackrtcg.com/reviewed-card.webp', sourceAttribution: 'Example approved source' };
  delete dto.set.printedTotal;
  const row = toRecognitionRow(dto);
  assert.equal(row.set_printed_total, null);
  assert.equal(row.raw_data.set.printedTotal, undefined);
  const result = await searchCollectorOcrCandidates([{ role: 'name', text: 'Pikachu' }], 'en', { search: async () => [row] });
  assert.equal(normalizeCard(result.cards[0]).imageUrl, dto.variants[0].image.deliveryUrl);
  assert.equal(normalizeCard(result.cards[0]).imageAttribution, 'Example approved source');
});

test('browser adapter enforces five rows; unchanged native ceilings remain three queries and thirty rows', async (t) => {
  let url;
  globalValue(t, 'fetch', async (input) => { url = input; return response(Array.from({ length: 60 }, (_, n) => card({ cardId: id(n + 20) }))); });
  const found = await searchLocalPokemonCards('Pikachu', { language: 'en', limit: 500 });
  assert.equal(found.length, 5);
  assert.equal(new URL(url, 'https://collector.example').searchParams.get('limit'), '5');
  assert.equal(COLLECTOR_OCR_QUERY_LIMIT, 30);
  assert.equal(COLLECTOR_OCR_MAX_QUERIES, 3);
  assert.equal(COLLECTOR_OCR_DEADLINE_MS, 8000);
});

test('browser applies its documented total lookup deadline and aborts the real adapter request', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let transportSignal;
  globalValue(t, 'fetch', (_url, options) => { transportSignal = options.signal; return new Promise(() => {}); });
  let completed = false;
  const lookup = findCandidates({ name: 'Pikachu', language: 'en' }).then((result) => { completed = true; return result; });
  t.mock.timers.tick(WEB_CATALOGUE_DEADLINE_MS - 1);
  await Promise.resolve();
  assert.equal(completed, false);
  t.mock.timers.tick(1);
  const result = await lookup;
  assert.equal(result.status, 'timed_out');
  assert.equal(result.cards.length, 0);
  assert.equal(transportSignal.aborted, true);
});

test('catalogue errors, deadlines and cancellation remain failures, never demo candidates', async (t) => {
  globalValue(t, 'fetch', async () => new Response('{}', { status: 503 }));
  assert.equal((await findCandidates({ name: 'Pikachu', language: 'en' })).status, 'unavailable');
  let transportSignal;
  const timeout = await searchCollectorOcrCandidates([{ role: 'name', text: 'Pikachu' }], 'en', {
    deadlineMs: 3, search: (_query, options) => { transportSignal = options.signal; return new Promise(() => {}); },
  });
  assert.equal(timeout.status, 'timed_out');
  assert.equal(timeout.cards.length, 0);
  assert.equal(transportSignal.aborted, true);
  const controller = new AbortController();
  globalValue(t, 'fetch', (_url, options) => new Promise((_resolve, reject) => options.signal.addEventListener('abort', () => reject(new DOMException('Stopped', 'AbortError')), { once: true })));
  const running = findCandidates({ name: 'Pikachu', language: 'en', signal: controller.signal });
  controller.abort();
  await assert.rejects(running, { name: 'AbortError' });
});

test('editable OCR fields preserve ambiguity and full collector prefixes', () => {
  assert.deepEqual(extractEditableFields('BASIC\nPikachu HP 60', 'SV3 025/165 ©2025').name, 'Pikachu');
  const ambiguous = extractEditableFields('Pikachu\nRaichu', 'SV3 025/165 026/165');
  assert.equal(ambiguous.name, '');
  assert.equal(ambiguous.number, '');
  assert.equal(extractEditableFields('Pikachu', 'TG19/TG30').number, 'TG19/TG30');
  assert.equal(extractEditableFields('Pikachu', 'TG19/TG30').setCode, '');
  assert.equal(extractEditableFields('HP 60', '2025').name, '');
  assert.equal(extractEditableFields('', '').name, '');
});

test('a bare promo number requires name evidence instead of quietly returning no_text', async () => {
  await assert.rejects(findCandidates({ number: 'SM183', language: 'en' }), /printed card name too/);
});

test('bare printed promo retrieval is precise while native name/language and exact-number checks remain mandatory', async (t) => {
  const queries = [];
  const dto = card({ collectorNumber: { value: 'SM183' },
    set: { setId: id(3), setCode: 'SMP', nativeName: 'SM Black Star Promos', englishDisplayName: 'SM Black Star Promos' } });
  globalValue(t, 'fetch', async (url) => {
    queries.push(new URL(url, 'https://collector.example').searchParams.get('q'));
    return response([dto,
      card({ cardId: id(8), collectorNumber: { value: 'SM184' } }),
      card({ cardId: id(9), collectorNumber: { value: 'SM183' }, names: { native: 'Mewtwo', englishDisplay: 'Mewtwo' } }),
      card({ cardId: id(10), languageCode: 'ja', collectorNumber: { value: 'SM183' } }),
    ]);
  });
  const result = await findCandidates({ name: 'Pikachu', number: 'SM183', language: 'en' });
  assert.deepEqual(queries, ['SM183']);
  assert.deepEqual(result.queries, queries, 'the evidence records the actual retrieval query');
  assert.deepEqual(result.nativeQueries, ['Pikachu'], 'the unchanged native name-evidence plan remains visible');
  assert.equal(result.queryCount, 1);
  assert.equal(result.cards.length, 1);
  assert.equal(result.cards[0].id, dto.cardId);
  assert.equal(result.cards[0].number, 'SM183');
  assert.equal(result.reviewRequired, true);
});

function photoRuntime(t, { hangAction, width = 630, height = 880 } = {}) {
  const workers = [];
  let closed = 0;
  globalValue(t, 'createImageBitmap', async () => ({ width, height, close() { closed += 1; } }));
  globalValue(t, 'OffscreenCanvas', class {
    constructor(w, h) { this.width = w; this.height = h; }
    getContext() { return { drawImage() {} }; }
    async convertToBlob() { return new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }); }
  });
  globalValue(t, 'Worker', class {
    constructor(url) { this.url = url; this.commands = []; this.terminated = false; workers.push(this); }
    postMessage(message) {
      this.commands.push(message);
      if (message.action === hangAction) return;
      const number = this.commands.filter((item) => item.action === 'recognize').length;
      const data = message.action === 'recognize' ? { text: number === 1 ? 'Pikachu HP60' : 'SV3 025/165' } : {};
      queueMicrotask(() => this.onmessage?.({ data: { ...message, status: 'resolve', data } }));
    }
    terminate() { this.terminated = true; }
  });
  return { workers, closed: () => closed };
}

test('photo lifecycle uses local bytes, two bounded crops, and pinned worker/core/language data', async (t) => {
  const runtime = photoRuntime(t);
  let requests = 0;
  globalValue(t, 'fetch', async () => { requests += 1; throw new Error('No image network transport expected.'); });
  const result = await readCardPhoto(new Blob(['test bytes'], { type: 'image/jpeg' }), { language: 'zh-tw' });
  assert.equal(result.name, 'Pikachu');
  assert.equal(result.number, '025/165');
  assert.equal(requests, 0);
  const worker = runtime.workers[0];
  assert.deepEqual(worker.commands.map((item) => item.action), ['load', 'loadLanguage', 'initialize', 'setParameters', 'recognize', 'recognize']);
  assert.equal(worker.commands[0].payload.options.corePath, OCR_ENGINE.corePath);
  assert.equal(worker.commands[1].payload.langs, 'chi_tra');
  assert.match(worker.commands[1].payload.options.langPath, /chi_tra@1\.0\.0\/4\.0\.0_best_int$/);
  assert.equal(worker.commands[4].payload.image instanceof Uint8Array, true);
  assert.equal(worker.commands[4].payload.options.rectangle.top < worker.commands[5].payload.options.rectangle.top, true);
  assert.equal(worker.terminated, true);
  assert.equal(runtime.closed(), 1);
  // Worker/image boundaries are deliberately controlled here. This checks local
  // lifecycle and pins, and is not a claim about OCR quality on a physical card.
});

test('photo abort terminates a worker still loading rather than accepting a late result', async (t) => {
  const runtime = photoRuntime(t, { hangAction: 'load' });
  const controller = new AbortController();
  const reading = readCardPhoto(new Blob(['test bytes'], { type: 'image/png' }), { language: 'en', signal: controller.signal });
  await new Promise(setImmediate);
  assert.equal(runtime.workers.length, 1);
  controller.abort();
  await assert.rejects(reading, { name: 'AbortError' });
  assert.equal(runtime.workers[0].terminated, true);
  assert.equal(runtime.closed(), 1);
});

test('photo deadline also terminates stalled model initialization', async (t) => {
  const runtime = photoRuntime(t, { hangAction: 'loadLanguage' });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const reading = readCardPhoto(new Blob(['test bytes'], { type: 'image/png' }), { language: 'ja' });
  const rejected = assert.rejects(reading, { name: 'TimeoutError' });
  await new Promise(setImmediate);
  t.mock.timers.tick(OCR_LIMITS.deadlineMs);
  await rejected;
  assert.equal(runtime.workers[0].terminated, true);
  assert.equal(runtime.closed(), 1);
});

test('unsupported/oversized/landscape photos fail before any worker or catalogue request', async (t) => {
  const runtime = photoRuntime(t, { width: 1200, height: 800 });
  await assert.rejects(readCardPhoto(new Blob(['<svg/>'], { type: 'image/svg+xml' }), { language: 'en' }), /JPEG, PNG or WebP/);
  await assert.rejects(readCardPhoto(new Blob([new Uint8Array(OCR_LIMITS.fileBytes + 1)], { type: 'image/jpeg' }), { language: 'en' }), /15 MB/);
  await assert.rejects(readCardPhoto(new Blob(['test'], { type: 'image/jpeg' }), { language: 'en' }), /upright card/);
  assert.equal(runtime.workers.length, 0);
});
