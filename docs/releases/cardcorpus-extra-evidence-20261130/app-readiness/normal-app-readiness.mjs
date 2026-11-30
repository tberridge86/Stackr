/** Exact-source control-flow probe. No network/native inference/deployments. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';

const revision = '665523719b1d637ec4c06fbcbfd209e565a4a01f';
const args = new Map();
for (let i = 2; i < process.argv.length; i += 2) args.set(process.argv[i], process.argv[i + 1]);
const repo = args.get('--repo');
const output = args.get('--output');
const probesDir = args.get('--probes');
assert(repo && output, 'Required: --repo <checkout> --output <directory>; optional --probes <receipt directory>');
const sources = {};
const receipts = {};
const sourcePaths = [
  'eas.json', 'app/scan/index.tsx', 'features/scan/ScanScreen.tsx', 'lib/config.ts',
  'lib/localOcrCardMatcher.ts', 'lib/onDeviceVisualMatcher.ts',
  'lib/recognition/featureFlags.ts', 'lib/recognition/orchestrator.ts',
  'lib/recognition/orchestratorCore.ts', 'lib/recognition/types.ts',
  'lib/recognition/engines/legacyEngine.ts', 'lib/recognition/engines/localOnDeviceV1.ts',
  'lib/recognition/engines/stackrApiV1.ts', 'lib/recognition/localOnDeviceInference.ts',
  'assets/models/card_identity/model-manifest.json', 'assets/catalogue/catalogue-manifest.json',
];
for (const file of sourcePaths) {
  const bytes = execFileSync('git', ['show', `${revision}:${file}`], { cwd: repo, maxBuffer: 4 * 1024 * 1024 });
  sources[file] = bytes.toString('utf8');
  receipts[file] = {
    bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    git_blob_sha: execFileSync('git', ['rev-parse', `${revision}:${file}`], { cwd: repo, encoding: 'utf8' }).trim(),
    source_url: `https://github.com/tberridge86/Stackr/blob/${revision}/${file}`,
  };
}

const eas = JSON.parse(sources['eas.json']);
const productionEnv = eas.build.production.env;
const model = JSON.parse(sources['assets/models/card_identity/model-manifest.json']);
const catalogue = JSON.parse(sources['assets/catalogue/catalogue-manifest.json']);
const calls = { local: 0, stackrApi: 0, legacy: 0, apiIdentify: 0, dynamicImport: 0 };
const context = vm.createContext({
  process: { env: { ...productionEnv } },
  Date, setTimeout, clearTimeout, console,
  require(specifier) {
    if (specifier === '../../assets/models/card_identity/model-manifest.json') return model;
    if (specifier === '../../assets/catalogue/catalogue-manifest.json') return catalogue;
    throw new Error(`Unexpected require: ${specifier}`);
  },
});
const modules = new Map();
function synthetic(name, exports) {
  const m = new vm.SyntheticModule(Object.keys(exports), function () {
    for (const [key, value] of Object.entries(exports)) this.setExport(key, value);
  }, { context, identifier: name });
  return m;
}
function sourceModule(file) {
  if (modules.has(file)) return modules.get(file);
  const m = new vm.SourceTextModule(stripTypeScriptTypes(sources[file], { mode: 'strip' }), {
    context,
    identifier: `git:${revision}:${file}`,
    importModuleDynamically(specifier) {
      calls.dynamicImport += 1;
      throw new Error(`Unexpected dynamic import in blocked-path probe: ${specifier}`);
    },
  });
  modules.set(file, m);
  return m;
}
const events = synthetic('probe:events', {
  buildRecognitionEvent: input => ({ ...input }),
  createAnonymousScanId: () => 'source-readiness-probe',
  createScannerDiagnostics: input => ({ ...input }),
  clampConfidence: n => n,
});
function mockEngine(key, id) {
  return {
    id, modelManifest: { version: 'probe-only' }, catalogueManifest: { version: 'probe-only' },
    async recognize(request) {
      calls[key] += 1;
      return {
        outcome: 'accepted', engineId: id, candidates: [{ identity: { id: 'probe-only' } }],
        acceptedCandidate: { identity: { id: 'probe-only' } },
        diagnostics: { anonymousScanId: request.anonymousScanId, events: [] },
      };
    },
  };
}
const mockEngines = {
  local: mockEngine('local', 'local_on_device_v1'),
  stackrApi: mockEngine('stackrApi', 'stackr_api_v1'),
  legacy: mockEngine('legacy', 'existing_legacy_engine'),
};
const localMock = synthetic('probe:local-engine', { localOnDeviceV1Engine: mockEngines.local });
const shadow = synthetic('probe:shadow', { buildRecognitionShadowModeSnapshot: () => { throw new Error('Unexpected shadow invocation'); } });
const erasedTypes = synthetic('probe:erased-types', {});
const apiClient = synthetic('probe:api-client', {
  stackrApiClient: { recognitionIdentify: async () => { calls.apiIdentify += 1; throw new Error('Unexpected live-API path in probe'); } },
});
const scannerClient = synthetic('probe:scanner-client', { getScannerClientContext: () => ({ appVersion: 'probe', platform: 'unknown', deviceTier: 'probe' }) });

const flagModule = sourceModule('lib/recognition/featureFlags.ts');
await flagModule.link(() => { throw new Error('Unexpected feature-flag import'); });
await flagModule.evaluate();
const inferenceModule = sourceModule('lib/recognition/localOnDeviceInference.ts');
await inferenceModule.link(() => { throw new Error('Unexpected inference import'); });
await inferenceModule.evaluate();
const orchestrator = sourceModule('lib/recognition/orchestratorCore.ts');
await orchestrator.link(specifier => {
  if (specifier === './events') return events;
  if (specifier === './featureFlags') return flagModule;
  if (specifier === './engines/localOnDeviceV1') return localMock;
  if (specifier === '../recognitionShadowModePilotCore') return shadow;
  if (specifier === './types') return erasedTypes;
  throw new Error(`Unexpected core import: ${specifier}`);
});
await orchestrator.evaluate();

const request = {
  anonymousScanId: 'source-readiness-probe', requestedAt: '2026-11-30T00:00:00.000Z',
  cards: [{ id: 'probe-image', uri: 'probe://unread-image', base64: 'not-used', sourceRole: 'primary' }],
  quality: null, ocrEvidence: null,
};
const flags = flagModule.namespace.getRecognitionFeatureFlags(productionEnv);
assert.equal(flags.localRecognitionEnabled, false);
assert.equal(flags.onDeviceEmbeddingEnabled, false);
assert.equal(flags.stackrRecognitionPrimary, false);
assert.equal(flags.ximilarEmergencyFallback, false);
assert.equal(flags.legacyCloudFallbackEnabled, false);
assert.equal(flags.localRecognitionShadowMode, false);
assert.equal(flags.stackrApiEnabled, true);
const profileResult = await orchestrator.namespace.recognizeCard(request, { featureFlags: flags, engines: mockEngines, engineTimeoutMs: 10 });
assert.equal(profileResult.outcome, 'rescan_required');
assert.equal(profileResult.error.code, 'RECOGNITION_ENGINES_DISABLED');
assert.equal(profileResult.candidates.length, 0);
assert.deepEqual(calls, { local: 0, stackrApi: 0, legacy: 0, apiIdentify: 0, dynamicImport: 0 });
const profileCalls = { ...calls };

// Probe-only positive control proves that the harness can observe a selected
// engine call. It changes an in-memory test option, not any source/build flag.
const positiveControl = await orchestrator.namespace.recognizeCard(request, {
  featureFlags: { ...flags, stackrRecognitionPrimary: true }, engines: mockEngines, engineTimeoutMs: 10,
});
assert.equal(positiveControl.outcome, 'accepted');
assert.equal(calls.stackrApi, 1);

const readiness = inferenceModule.namespace.getLocalOnDeviceReadiness();
assert.equal(readiness.ready, false);
assert.deepEqual(Array.from(readiness.blockers), ['LOCAL_MODEL_BLOCKED', 'LOCAL_MODEL_MISSING', 'LOCAL_CATALOGUE_BLOCKED', 'LOCAL_CATALOGUE_MISSING']);
const localResult = await inferenceModule.namespace.runLocalOnDeviceV1Inference(request);
assert.equal(localResult.status, 'blocked');
assert.equal(localResult.error.code, 'LOCAL_MODEL_BLOCKED');

const realApiEngine = sourceModule('lib/recognition/engines/stackrApiV1.ts');
await realApiEngine.link(specifier => {
  if (specifier === '../events') return events;
  if (specifier === '../localOnDeviceInference') return inferenceModule;
  if (specifier === '../../stackrApiV1') return apiClient;
  if (specifier === '../../scannerClientContext') return scannerClient;
  if (specifier === '../types') return erasedTypes;
  throw new Error(`Unexpected API-engine import: ${specifier}`);
});
await realApiEngine.evaluate();
const apiResult = await realApiEngine.namespace.stackrApiV1RecognitionEngine.recognize(request);
assert.equal(apiResult.error.code, 'STACKR_API_EMBEDDING_UNAVAILABLE');
assert.equal(calls.apiIdentify, 0);
assert.equal(calls.dynamicImport, 0);

const legacyModule = sourceModule('lib/recognition/engines/legacyEngine.ts');
await legacyModule.link(specifier => {
  if (specifier === '../events') return events;
  if (specifier === '../types') return erasedTypes;
  throw new Error(`Unexpected legacy import: ${specifier}`);
});
await legacyModule.evaluate();
const legacyResult = await legacyModule.namespace.existingLegacyEngine.recognize(request);
assert.equal(legacyResult.error.code, 'LEGACY_SERVER_FALLBACK_REQUIRED');
assert.equal(legacyResult.candidates.length, 0);

const noCardCorpusInNormalPath = ['features/scan/ScanScreen.tsx', 'lib/recognition/orchestrator.ts', 'lib/recognition/orchestratorCore.ts', 'lib/recognition/types.ts'].every(p => !/cardcorpus/i.test(sources[p]));
assert.equal(noCardCorpusInNormalPath, true);
const probeReceipts = {};
if (probesDir) {
  for (const file of ['public-api-probes.json', 'availability-followup.json']) {
    const bytes = fs.readFileSync(path.join(probesDir, file));
    const values = JSON.parse(bytes);
    probeReceipts[file] = {
      sha256: createHash('sha256').update(bytes).digest('hex'),
      observations: values.map(o => ({
        observed_at_utc: o.observed_at_utc, url: o.url, status: o.status,
        body_sha256: createHash('sha256').update(o.body).digest('hex'),
        decoded_body: JSON.parse(o.body),
      })),
      verification_scope: 'Parent-collected public HTTP receipts read and summarized; child did not repeat live requests.',
    };
  }
}
const result = {
  observed_at_utc: new Date().toISOString(),
  source_revision: revision,
  source_sha256_and_git_blobs: receipts,
  runtime: { node: process.version, mechanism: 'node:module stripTypeScriptTypes with vm.SourceTextModule', native_or_network_execution: false },
  production_profile: { name: 'production', channel: eas.build.production.channel, resolved_recognition_flags: flags },
  exact_source_probes: {
    production_orchestrator: { outcome: profileResult.outcome, error_code: profileResult.error.code, candidate_count: profileResult.candidates.length, engine_calls: profileCalls },
    mock_positive_control: { outcome: positiveControl.outcome, stackr_api_mock_calls: 1, scope: 'In-memory test option only; no build/source setting changed, no real API call' },
    packaged_model_readiness: { ready: readiness.ready, blockers: Array.from(readiness.blockers), local_inference_status: localResult.status, local_inference_error: localResult.error.code },
    actual_api_engine_with_packaged_manifests: { outcome: apiResult.outcome, error_code: apiResult.error.code, network_client_calls: calls.apiIdentify },
    actual_legacy_engine: { outcome: legacyResult.outcome, error_code: legacyResult.error.code, candidate_count: legacyResult.candidates.length },
  },
  model_assets: { status: model.status, approvedForMobileInference: model.approvedForMobileInference, modelFileExists: model.files.fullPrecisionModel.exists, modelFileSha256: model.files.fullPrecisionModel.sha256 },
  catalogue_assets: { status: catalogue.status, approvedForInstall: catalogue.approvedForInstall, embedding_count: catalogue.embeddings.count, canonical_metadata_rows: catalogue.canonicalCards.count },
  separate_local_ocr_path: {
    enabled_by_source_default: productionEnv.EXPO_PUBLIC_SCAN_LOCAL_OCR_MATCHER !== 'false',
    strong_branch_present: true,
    strong_requires_independent_visual_confirmation: true,
    visual_confirmation_minimum_similarity: 0.55,
    separate_visual_flag_in_production_profile: productionEnv.EXPO_PUBLIC_ON_DEVICE_VISUAL ?? null,
    separate_visual_flag_default_enabled: false,
    ambiguous_candidates_retained_for_non_inventory_flow: true,
    caveat: 'Source capability only. Actual OCR text, installed catalogue, native visual model and build/remote environment were not exercised.',
  },
  cardcorpus_in_normal_scanner_sources: !noCardCorpusInNormalPath,
  public_http_receipts: probeReceipts,
  limitations: [
    'Current checked-in production profile is not evidence of the installed binary, OTA bundle or EAS remote environment values.',
    'Mocks replace diagnostics/native engine imports in the routing probe; no images, native capture or backend inference were executed.',
    'The actual local readiness and API engine blocked path used the exact main source and its real bundled manifests; HTTP client was a call-counting test boundary.',
    'Local OCR/manual candidate paths remain in source; this does not establish their device accuracy or current cache availability.',
    'A healthy gateway health route does not demonstrate healthy downstream catalogue/backend or scanner delivery.',
    'The public probes establish endpoint failures at recorded times, not loss of database contents or the state of every StackR feature.',
    'No source toggle, infrastructure change, policy activation or deployment occurred.',
  ],
};
fs.mkdirSync(output, { recursive: true });
fs.writeFileSync(path.join(output, 'normal-app-readiness.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({ source_revision: revision, production_orchestrator: result.exact_source_probes.production_orchestrator, packaged_readiness: result.exact_source_probes.packaged_model_readiness, api_engine: result.exact_source_probes.actual_api_engine_with_packaged_manifests, legacy_engine: result.exact_source_probes.actual_legacy_engine }, null, 2));
