import { COLLECTOR_SCAN_LANGUAGES, searchCollectorOcrCandidates } from './recognition-core.js';
import { searchLocalPokemonCards } from './catalogue-search.js';

export const SCAN_LANGUAGES = COLLECTOR_SCAN_LANGUAGES;
// Browser-only lookup bound, raised after observed public API reads took 6.97s
// and 12.82s for five rows. The unchanged native helper retains its 8s default.
export const WEB_CATALOGUE_DEADLINE_MS = 28_000;
export const OCR_LIMITS = Object.freeze({ fileBytes: 15 * 1024 * 1024, imagePixels: 40_000_000, imageEdge: 2048, deadlineMs: 90_000 });
export const OCR_ENGINE = Object.freeze({
  name: 'Tesseract.js', version: '6.0.1', coreVersion: '6.0.0', dataVersion: '1.0.0',
  workerUrl: 'https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/worker.min.js',
  corePath: 'https://cdn.jsdelivr.net/npm/tesseract.js-core@6.0.0',
  languageBase: 'https://cdn.jsdelivr.net/npm/@tesseract.js-data',
  dataDirectory: '4.0.0_best_int',
  source: 'https://github.com/naptha/tesseract.js/tree/v6.0.1',
});
const OCR_LANGUAGE = Object.freeze({ en: 'eng', ja: 'jpn', 'zh-cn': 'chi_sim', 'zh-tw': 'chi_tra', ko: 'kor' });
const MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

function abortError() { return new DOMException('Scan cancelled.', 'AbortError'); }
function requireLanguage(language) {
  if (!Object.hasOwn(OCR_LANGUAGE, language)) throw new Error('Choose English, Japanese, Simplified Chinese, Traditional Chinese (Taiwan), or Korean.');
  return OCR_LANGUAGE[language];
}
function clean(value) { return String(value ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim(); }
function numberKey(value) { return clean(value).toUpperCase().replace(/\s+/g, '').replace(/(^|[A-Z-])0+(?=\d)/g, '$1'); }

/** Fields are observations to edit, never a guessed card identity or confidence score. */
export function extractEditableFields(nameText, lowerText) {
  const names = [...new Set(String(nameText || '').split(/\r?\n/)
    .map((line) => clean(line).replace(/\bHP\s*\d+\b|\b\d+\s*HP\b/gi, '')
      .replace(/\b(?:BASIC|STAGE\s*\d+)\b/gi, '').trim())
    .filter((line) => line.length > 0 && line.length <= 80 && /\p{L}/u.test(line)
      && !/^(?:たね|[12]進化|基礎|基础|基本|기본)$/u.test(line)))];
  const bottom = clean(lowerText);
  const numbers = [...new Set([...bottom.matchAll(/\b([A-Z]{0,5}\d{1,4})\s*[/⁄∕]\s*([A-Z]{0,5}\d{1,4})\b/gi)]
    .map((match) => `${match[1]}/${match[2]}`.toUpperCase()))];
  const numberParts = new Set(numbers.flatMap((value) => value.split('/')));
  // Ambiguous letter-only logos are left for the collector to enter. A number
  // or a copyright year alone is never promoted to a set code.
  const codes = [...new Set([...bottom.toUpperCase().matchAll(/\b([A-Z]{1,4}\d{1,3}[A-Z]?)\b/g)]
    .map((match) => match[1]).filter((value) => !/^HP\d/.test(value) && !numberParts.has(value)))];
  return {
    name: names.length === 1 ? names[0] : '',
    number: numbers.length === 1 ? numbers[0] : '',
    setCode: codes.length === 1 ? codes[0] : '',
    regions: [
      { role: 'name', text: String(nameText || '') },
      { role: 'collector-number', text: String(lowerText || '') },
      { role: 'set-code', text: String(lowerText || '') },
    ],
  };
}

/** Editable evidence enters the unchanged native ranking and canonical-language checks. */
export async function findCandidates({ name = '', number = '', setCode = '', language, signal } = {}) {
  requireLanguage(language);
  const fields = { name: clean(name), number: clean(number), setCode: clean(setCode) };
  if (fields.name.length > 80 || fields.number.length > 24 || fields.setCode.length > 16) throw new Error('Shorten the card name, printed number, or set code.');
  if (fields.number && !/^[A-Z]{0,5}\d{1,4}(?:\s*[/⁄∕]\s*[A-Z]{0,5}\d{1,4})?$/i.test(fields.number)) throw new Error('Enter the printed collector number, for example 025/165 or SVP123.');
  const regions = [
    { role: 'name', text: fields.name },
    { role: 'collector-number', text: fields.number },
    { role: 'set-code', text: fields.setCode },
  ];
  const bareNumber = fields.number && !/[/⁄∕]/.test(fields.number) ? numberKey(fields.number) : null;
  if (bareNumber && !fields.name) throw new Error('Enter the printed card name too, or enter the full printed number fraction such as 025/165.');
  const setKey = fields.setCode.toUpperCase().replace(/\s+/g, '');
  const filter = (rows) => rows.filter((row) => {
    if (bareNumber && numberKey(row.number) !== bareNumber) return false;
    if (setKey && clean(row.raw_data?.set?.set_code).toUpperCase().replace(/\s+/g, '') !== setKey) return false;
    return true;
  });
  const actualQueries = [];
  const result = await searchCollectorOcrCandidates(regions, language, {
    signal, deadlineMs: WEB_CATALOGUE_DEADLINE_MS,
    search: async (query, options) => {
      // The shared planner uses fractions as number-query evidence. For a bare
      // printed ID, narrow this browser transport with the collector's exact
      // entered number; keep the original name evidence for native filtering.
      const retrievalQuery = bareNumber
        ? (/^[A-Z]/i.test(fields.number) ? fields.number.toUpperCase() : `${fields.name} ${fields.number}`)
        : query;
      actualQueries.push(retrievalQuery);
      return filter(await searchLocalPokemonCards(retrievalQuery, {
        ...options, onCanonicalResults: (rows) => options.onCanonicalResults(filter(rows)),
      }));
    },
  });
  return { ...result, queries: actualQueries, nativeQueries: result.queries };
}

/**
 * The pinned worker uses the exact message protocol in v6.0.1/src/createWorker.js.
 * Owning the worker immediately lets cancellation stop startup/model downloads;
 * createWorker() itself only exposes terminate() after initialization resolves.
 */
function startOcrWorker(onProgress, signal) {
  if (typeof Worker === 'undefined') throw new Error('This browser cannot run local OCR. Enter the card details manually.');
  const blobUrl = URL.createObjectURL(new Blob([`importScripts(${JSON.stringify(OCR_ENGINE.workerUrl)});`], { type: 'application/javascript' }));
  let worker;
  try { worker = new Worker(blobUrl); } catch (error) { URL.revokeObjectURL(blobUrl); throw error; }
  let sequence = 0;
  let ended = false;
  const pending = new Map();
  function close(error) {
    if (ended) return;
    ended = true;
    worker.terminate();
    URL.revokeObjectURL(blobUrl);
    signal.removeEventListener('abort', onAbort);
    for (const job of pending.values()) job.reject(error || abortError());
    pending.clear();
  }
  const onAbort = () => close(signal.reason || abortError());
  signal.addEventListener('abort', onAbort, { once: true });
  worker.onerror = () => close(new Error('Local OCR could not load. Check your connection or enter the card details manually.'));
  worker.onmessage = ({ data: message }) => {
    if (ended || !message || message.workerId !== 'stackr-photo') return;
    if (message.status === 'progress') {
      try { onProgress?.(message.data); } catch { /* UI feedback cannot break worker cleanup. */ }
      return;
    }
    const key = `${message.action}:${message.jobId}`;
    const job = pending.get(key);
    if (!job) return;
    pending.delete(key);
    if (message.status === 'resolve') job.resolve(message.data);
    else job.reject(new Error('Local OCR could not read this image. Try a clearer photo or enter the card details manually.'));
  };
  if (signal.aborted) onAbort();
  return {
    close,
    job(action, payload) {
      if (ended) return Promise.reject(signal.reason || abortError());
      const jobId = `photo-${++sequence}`;
      return new Promise((resolve, reject) => {
        pending.set(`${action}:${jobId}`, { resolve, reject });
        try { worker.postMessage({ workerId: 'stackr-photo', jobId, action, payload }); }
        catch (error) { pending.delete(`${action}:${jobId}`); reject(error); }
      });
    },
  };
}

function canvas(width, height) {
  const output = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(width, height) : document.createElement('canvas');
  output.width = width;
  output.height = height;
  return output;
}
async function pngBytes(output) {
  const blob = output.convertToBlob
    ? await output.convertToBlob({ type: 'image/png' })
    : await new Promise((resolve, reject) => output.toBlob((value) => value ? resolve(value) : reject(new Error('Could not prepare the photo.')), 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
}
async function decodePhoto(file, signal) {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    if (signal.aborted) { bitmap.close(); throw signal.reason || abortError(); }
    return { image: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
  }
  const url = URL.createObjectURL(file);
  const image = new Image();
  return new Promise((resolve, reject) => {
    const onAbort = () => { image.src = ''; URL.revokeObjectURL(url); reject(signal.reason || abortError()); };
    signal.addEventListener('abort', onAbort, { once: true });
    image.onload = () => {
      signal.removeEventListener('abort', onAbort);
      URL.revokeObjectURL(url);
      resolve({ image, width: image.naturalWidth, height: image.naturalHeight, close() { image.src = ''; } });
    };
    image.onerror = () => {
      signal.removeEventListener('abort', onAbort);
      URL.revokeObjectURL(url);
      reject(new Error('This image cannot be opened. Choose a JPEG, PNG or WebP photo.'));
    };
    if (signal.aborted) onAbort(); else image.src = url;
  });
}

/** Local image pixels only. CDN requests download OCR code/models; only text reaches catalogue search. */
export async function readCardPhoto(file, { language, signal, onProgress } = {}) {
  const lang = requireLanguage(language);
  if (!(file instanceof Blob) || !MIME_TYPES.has(file.type.toLowerCase())) throw new Error('Choose one JPEG, PNG or WebP photo.');
  if (!file.size || file.size > OCR_LIMITS.fileBytes) throw new Error('Choose a photo smaller than 15 MB.');
  if (signal?.aborted) throw abortError();
  const controller = new AbortController();
  const externalAbort = () => controller.abort(abortError());
  signal?.addEventListener('abort', externalAbort, { once: true });
  const deadline = setTimeout(() => controller.abort(new DOMException('Local OCR timed out. Try a smaller, clearer photo or enter the card details manually.', 'TimeoutError')), OCR_LIMITS.deadlineMs);
  let rejectStop;
  const stopped = new Promise((_resolve, reject) => { rejectStop = reject; });
  const onStop = () => rejectStop(controller.signal.reason || abortError());
  controller.signal.addEventListener('abort', onStop, { once: true });
  // Race every stage, including image decode and model download, against the same bound.
  const stage = (promise) => Promise.race([promise, stopped]);
  let photo;
  let worker;
  try {
    photo = await stage(decodePhoto(file, controller.signal));
    if (!photo.width || !photo.height || photo.width * photo.height > OCR_LIMITS.imagePixels) throw new Error('Use a photo of at most 40 megapixels.');
    if (photo.width >= photo.height) throw new Error('Rotate and crop the photo to one upright card before reading it.');
    if (photo.width < 200 || photo.height < 280) throw new Error('The card is too small to read. Use a closer photo.');
    const scale = Math.min(1, OCR_LIMITS.imageEdge / Math.max(photo.width, photo.height));
    const width = Math.round(photo.width * scale);
    const height = Math.round(photo.height * scale);
    const source = canvas(width, height);
    const context = source.getContext('2d');
    if (!context) throw new Error('This browser cannot prepare the photo. Enter the card details manually.');
    context.drawImage(photo.image, 0, 0, width, height);
    const bytes = await stage(pngBytes(source));
    worker = startOcrWorker(onProgress, controller.signal);
    await stage(worker.job('load', { options: { lstmOnly: true, corePath: OCR_ENGINE.corePath, logging: false } }));
    await stage(worker.job('loadLanguage', { langs: lang, options: {
      langPath: `${OCR_ENGINE.languageBase}/${lang}@${OCR_ENGINE.dataVersion}/${OCR_ENGINE.dataDirectory}`,
      cachePath: `stackr-ocr-${OCR_ENGINE.version}-data-${OCR_ENGINE.dataVersion}`, cacheMethod: 'write',
      gzip: true, lstmOnly: true,
    } }));
    await stage(worker.job('initialize', { langs: lang, oem: 1, config: {} }));
    await stage(worker.job('setParameters', { params: { tessedit_pageseg_mode: '6' } }));
    const rectangle = (left, top, cropWidth, cropHeight) => ({
      left: Math.round(left * width), top: Math.round(top * height),
      width: Math.round(cropWidth * width), height: Math.round(cropHeight * height),
    });
    const recognize = (area) => stage(worker.job('recognize', { image: bytes,
      options: { rectangle: area }, output: { text: true } }));
    const nameResult = await recognize(rectangle(0.025, 0.012, 0.75, 0.145));
    const bottomResult = await recognize(rectangle(0.01, 0.75, 0.98, 0.24));
    return extractEditableFields(nameResult?.text, bottomResult?.text);
  } finally {
    clearTimeout(deadline);
    signal?.removeEventListener('abort', externalAbort);
    controller.signal.removeEventListener('abort', onStop);
    worker?.close();
    photo?.close();
  }
}
