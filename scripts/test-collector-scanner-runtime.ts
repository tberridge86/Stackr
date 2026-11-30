import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import ts from 'typescript';
import * as scanIntent from '../lib/scanIntent';
import * as navigation from '../lib/scanNavigationSerialization';
import * as controlledImages from '../lib/tcgdexControlledCardReference';
import * as captureState from '../lib/scanAutoCaptureState';
import * as pipeline from '../lib/scannerRecognitionPipeline';
import type * as OcrSearch from '../lib/collectorOcrSearch';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
// Use the actual normalizer without importing unrelated catalogue/network
// modules. An identity mock would hide its unsupported-alias fallback to EN.
const pokemonSource = ts.createSourceFile('pokemonTcg.ts', readFileSync('lib/pokemonTcg.ts', 'utf8'), ts.ScriptTarget.ES2022, true);
const normalizerDeclaration = pokemonSource.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === 'normalizePokemonCardLanguage');
assert.ok(normalizerDeclaration, 'real catalogue language normalizer must remain available');
const languageModule = { exports: {} as { normalizePokemonCardLanguage: (language: string) => string } };
runInNewContext(ts.transpileModule(normalizerDeclaration.getText(pokemonSource), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { module: languageModule, exports: languageModule.exports });
const { normalizePokemonCardLanguage } = languageModule.exports;
function load(path: string, dependencies: Record<string, unknown>) {
  const module = { exports: {} as Record<string, any> };
  runInNewContext(ts.transpileModule(readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText, { module, exports: module.exports, console: { log() {}, warn() {}, error() {} },
    AbortController, setTimeout, clearTimeout, Buffer, process: { env: {} }, __DEV__: false,
    require: (name: string) => { assert.ok(name in dependencies, `${path} unexpectedly imports ${name}`); return dependencies[name]; },
  });
  return module.exports;
}
const appCapabilities = { commerce: false, collectorScanning: true, cardValuation: false, community: false, corocoroCollections: true };
const theme = { colors: new Proxy({}, { get: () => '#112233' }) };
const permission = { granted: true, status: 'granted' };
let params: Record<string, string> = {};
const routes: any[] = [];
const alerts: any[] = [];
let photoCount = 0;
let ownershipWrites = 0;
let priceRequests = 0;
let authUserId: string | null = null;
let authLoading = false;
let authError: string | null = null;
let authLookup: () => Promise<any> = async () => ({ data: { user: authUserId ? { id: authUserId } : null }, error: null });
const draftStorage = new Map<string, string>();
let draftWriteFails = false;
const draftCalls: { userId: string; card: Record<string, unknown> }[] = [];
let feedbackSaveFails = false;
const feedbackRecords: any[] = [];
const ocrCalls: { uri: string; script: string }[] = [];
const searchCalls: { query: string; options: any }[] = [];
const never = () => new Promise<never>(() => {});
const forbidden = (name: string) => () => { throw new Error(`Forbidden ${name} in collector scanner`); };
const noop = () => {};
const asyncNoop = async () => {};
const flags = { localRecognitionEnabled: false, localRecognitionShadowMode: false, onDeviceEmbeddingEnabled: false,
  stackrRecognitionPrimary: false, stackrApiEnabled: true, imageFallbackEnabled: false, legacyCloudFallbackEnabled: false,
  ximilarEmergencyFallback: false, scanFeedbackEnabled: true, recognitionFeedbackEnabled: true };
const thresholdSet = { version: 'test', thresholds: { autoCapture: { requiredStableFrames: 2, duplicateCooldownMs: 2000, highConfidenceSingleFrameScore: 90 }, recognition: { localAutoConfirmConfidence: 0.95 } } };
function catalogueCard(id = 'canonical-card', language = 'zh-hant') {
  return { id, name: 'Charizard ex', number: '199', language, set_id: 'canonical-set', set_name: '151',
    raw_data: { stackr: { canonical: true, cardId: id, defaultVariantId: 'holo-id', variants: [{ variantId: 'holo-id', variantCode: 'holo' }] }, set: { printedTotal: 165 } } };
}
let transport: (query: string, options: any) => Promise<any[]> = async () => [catalogueCard()];
const ocrSearch = load('lib/collectorOcrSearch.ts', {
  './cardSearch': { searchLocalPokemonCards: (query: string, options: any) => { searchCalls.push({ query, options }); return transport(query, options); } },
  './scanNavigationSerialization': navigation,
}) as typeof OcrSearch;
const manualDrafts = load('lib/manualCollectionDraft.ts', {
  '@react-native-async-storage/async-storage': {
    getItem: async (key: string) => draftStorage.get(key) ?? null,
    setItem: async (key: string, value: string) => { if (draftWriteFails) throw new Error('Device storage full'); draftStorage.set(key, value); },
    removeItem: async (key: string) => { draftStorage.delete(key); },
  }, './tcgdexControlledCardReference': controlledImages,
});
const CameraView = React.forwardRef((_props: any, ref: any) => {
  React.useImperativeHandle(ref, () => ({ takePictureAsync: async () => { photoCount += 1; return { uri: 'file://camera.jpg', width: 1200, height: 1800 }; } }));
  return React.createElement('CameraView', _props);
});
CameraView.displayName = 'TestCamera';
const native = {
  View: 'View', TouchableOpacity: 'TouchableOpacity', Pressable: 'Pressable', ScrollView: 'ScrollView', TextInput: 'TextInput', Image: 'Image',
  StyleSheet: { create: (styles: any) => styles, absoluteFill: {} }, useWindowDimensions: () => ({ width: 390, height: 844 }),
  AppState: { currentState: 'active', addEventListener: () => ({ remove: noop }) }, Alert: { alert: (...args: unknown[]) => alerts.push(args) },
  FlatList: ({ data, renderItem, ...props }: any) => React.createElement('FlatList', props, data.map((item: any, index: number) => React.createElement(React.Fragment, { key: String(index) }, renderItem({ item, index })))),
};
const router = { replace: (route: unknown) => routes.push(route), push: (route: unknown) => routes.push(route), back: () => routes.push('back') };
const common = {
  react: React, 'react-native': native, 'expo-router': { router, Stack: { Screen: 'StackScreen' }, Redirect: 'Redirect', useLocalSearchParams: () => params, usePathname: () => '/scan' },
  'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({ top: 44, bottom: 34, left: 0, right: 0 }) },
  '../../components/theme-context': { useTheme: () => ({ theme }) }, '../../components/Text': { Text: 'Text' },
  '../../components/StackrLoadingIndicator': { StackrLoadingIndicator: 'Loading' }, '../../lib/appCapabilities': { APP_CAPABILITIES: appCapabilities, CORE_COLLECTION_MODE: true },
  '../../lib/collectorOcrSearch': ocrSearch, '../../lib/recognition/featureFlags': { getRecognitionFeatureFlags: () => flags },
  '../../lib/scanIntent': scanIntent, '../../lib/scanLearning': { logScanLearningEvent: never },
  '../../lib/scannerClientContext': { getScannerClientContext: () => ({}) },
  '../../lib/scannerAnalytics': { getScannerFeatureFlags: () => ({}), buildScannerAnalyticsMetadata: () => ({}), classifyScannerErrorCategory: () => 'network', getMatchSource: () => 'manual', getRemoteRequestMs: () => null, getRemoteEndpointUsed: () => null },
  '../../lib/localQuickScanExperience': { getLocalQuickScanGuidance: () => ({ tone: 'idle' }), mapScannerCaptureStateToLocalQuickScanState: () => 'idle', normaliseLocalQuickScanReason: () => null, shouldShowLocalQuickScanOfflineIndicator: () => false,
    buildLocalQuickScanCandidateSummaries: () => [], getDiscreetConfidenceStatus: () => null, getLocalQuickScanCandidateDifferenceLabels: () => [] },
  '../../lib/scanCardReferenceHydration': { hydrateScanCardRowsWithLiveTcgdexReferences: async (cards: any[]) => cards },
  '../../lib/pokemonTcg': { attachLiveTcgdexCardReferences: async (cards: any[]) => cards, normalizePokemonCardLanguage },
  '../../lib/stackrDomainAdapter': { fetchStackrCardRows: forbidden('unbounded identity lookup'), fetchStackrPrice: async () => { priceRequests += 1; throw new Error('Prices held'); } },
  '../../lib/scanDiagnostics': { saveScanAttemptDiagnostics: noop, getScanAttemptDiagnostics: () => null },
  '../../lib/supabase': { supabase: { auth: { getUser: () => authLookup() }, from: () => { ownershipWrites += 1; throw new Error('Unexpected database call'); } } },
};
const captureDependencies = {
  ...common, '@expo/vector-icons': { Ionicons: 'Icon' }, '../../components/StackrNavigationIcon': { StackrNavigationIcon: 'NavIcon' },
  '@react-navigation/native': { useIsFocused: () => true }, buffer: { Buffer },
  '@react-native-async-storage/async-storage': { getItem: async () => null, setItem: asyncNoop },
  'expo-camera': { CameraView, useCameraPermissions: () => [permission, async () => permission] },
  'expo-file-system/legacy': { cacheDirectory: 'file://cache/', writeAsStringAsync: asyncNoop },
  '../../lib/haptics': { stackrHaptics: { scannerCaptureLocked: asyncNoop, analysisCompleted: asyncNoop, scannerAmbiguous: asyncNoop } },
  'expo-image-manipulator': { SaveFormat: { JPEG: 'jpeg' }, manipulateAsync: async (_uri: string, actions: any[], options: any) => {
    const crop = actions.find((action) => action.crop)?.crop;
    return { uri: `file://crop-${crop?.originY ?? 0}.jpg`, width: 720, height: 1000, base64: options.base64 ? 'valid-image-boundary' : null };
  } },
  'jpeg-js': { decode: forbidden('unused JPEG decoding') }, 'react-native-svg': { __esModule: true, default: 'Svg', Polygon: 'Polygon' },
  '@react-native-ml-kit/text-recognition': { __esModule: true, TextRecognitionScript: { LATIN: 'Latin', CHINESE: 'Chinese', JAPANESE: 'Japanese', KOREAN: 'Korean' }, default: { recognize: async (uri: string, script: string) => {
    ocrCalls.push({ uri, script });
    return { text: uri.includes('840') ? '199/165' : uri.includes('760') ? 'MEW' : 'Charizard ex' };
  } } },
  '../../lib/recognition/orchestrator': { identifyCardsDetailed: forbidden('visual/paid recognition') },
  '../../lib/ownerRecognitionCore': { OWNER_PRIVATE_RECOGNITION_ENABLED: true },
  '../../lib/recognition/localOnDeviceInference': { warmLocalOnDeviceV1: forbidden('model warmup') },
  '../../lib/cardSearch': { searchLocalPokemonCards: forbidden('unbounded screen search') },
  '../../lib/captureGeometry': {},
  '../../lib/config': { CARD_LOCALISATION_ENABLED: false, CAPTURE_GEOMETRY_V2_ENABLED: false, SCAN_AUTO_CAPTURE_V2_ENABLED: false,
    SCAN_BINDER_PAGE_V2_ENABLED: true, SCAN_LOCAL_OCR_MATCHER_ENABLED: true, SCAN_QUALITY_ENABLED: false, SCAN_QUALITY_DIAGNOSTICS_ENABLED: false },
  '../../lib/cardLocalisation': {}, '../../lib/scanQuality': {},
  '../../lib/scannerCalibration': { getDefaultScannerThresholdSet: () => thresholdSet, fetchActiveScannerThresholdSet: async () => thresholdSet, getAutoCaptureThresholds: () => thresholdSet.thresholds.autoCapture, getScanQualityCalibration: () => ({}) },
  '../../lib/localOcrCardMatcher': { matchLocalOcrCandidates: forbidden('cold full-index matcher'), extractLocalOcrSignals: () => ({ language: 'en', printedNumber: null, setCode: null }) },
  '../../lib/scanAutoCaptureState': captureState, '../../lib/scannerRecognitionPipeline': pipeline,
  '../../lib/binderPageScan': { BINDER_PAGE_LAYOUTS: [1, 2, 3], DEFAULT_BINDER_PAGE_LAYOUT: 1 }, '../../lib/binderPageScanStore': {},
  '../../lib/sellerScanAccess': { isPremiumSellerInventoryScan: () => true }, '../../lib/scanStore': { scanStore: { clear: noop, triggerCallback: forbidden('seller inventory callback') } },
  '../../lib/stackrApiV1': { stackrApiClient: {} }, '../../lib/scanNavigationSerialization': navigation,
  '../../lib/stackrCatalogueCache': { syncStackrCatalogueInBackground: forbidden('catalogue sync'), getPersistentStackrCatalogueCache: forbidden('whole catalogue cache') },
};
const Capture = load('features/scan/ScanScreen.tsx', captureDependencies).default;
const resultDependencies = {
  ...common,
  '../../components/ScanCardValuation': { ScanCardValuation: 'ScanCardValuation' },
  '@react-navigation/native': { useIsFocused: () => true },
  '../../components/auth-context': { useAuth: () => ({ user: authUserId ? { id: authUserId } : null, loading: authLoading, error: authError }) },
  '../../lib/manualCollectionDraft': { createManualCollectionDraft: (userId: string, card: Record<string, unknown>) => {
    draftCalls.push({ userId, card }); return manualDrafts.createManualCollectionDraft(userId, card);
  } },
  '../../components/StackrFunctionalIcon': { StackrFunctionalIcon: 'FunctionalIcon' }, '../../components/CardInspectionProvider': { useCardInspection: () => ({ inspectCard: noop }) },
  '../../lib/cardInspection': { showcaseVariantId: () => null }, '../../lib/editionImages': { getEditionVariantImageUrl: () => null },
  '../../components/StackrArtworkFallback': { StackrCardArtworkFallback: 'ArtworkFallback' }, '../../lib/stackrSizing': { stackrCardImageSizes: { cardAspectRatio: 0.716 } },
  '../../components/StackrBackButton': { StackrBackButton: 'BackButton' }, '../../components/StackrCardIdentity': { StackrCardIdentity: 'CardIdentity' }, '../../components/StackrScreen': { StackrCardActionIcon: 'CardActionIcon' },
  '../../components/profile-context': { useProfile: () => ({ profile: null }) },
  '../../components/trade-context': { useOptionalTrade: () => null },
  '../../components/app-mode-context': { useAppMode: () => ({ hydrated: true, premiumSellerAccess: { allowed: false } }) },
  '../../components/EditionAwareCardImage': 'CardImage', '../../components/PokeTraceMarketInsights': forbidden('market insights'),
  '../../components/RaritySymbol': { RaritySymbol: 'Rarity', RARITY_SYMBOL_CARD_OVERLAY: {} },
  '../../components/PremiumUI': { PremiumCard: 'PremiumCard', ProgressBadge: 'ProgressBadge', TrustBadge: 'TrustBadge' },
  '../../lib/binders': { fetchBinders: async () => [], fetchBinderById: forbidden('binder ownership before add') },
  '../../lib/scanCollectionVariantSave': { saveScanCollectionVariant: async () => { ownershipWrites += 1; throw new Error('Unexpected save'); } },
  '../../lib/recognitionFeedbackLoop': {
    createDeviceRecognitionFeedbackRecord: (input: any) => ({ ...input, localId: 'local-feedback' }),
    saveRecognitionFeedbackRecord: async (record: any) => {
      if (feedbackSaveFails) throw new Error('Device storage unavailable');
      feedbackRecords.push(record); return [record];
    },
  }, '../../lib/recognitionFeedbackCore': {}, '../../lib/recognitionShadowModePilot': {},
  '../../lib/stackrIcons': { stackrIcons: new Proxy({}, { get: (_target, key) => String(key) }) },
};
const Result = load('app/scan/result.tsx', resultDependencies).default;
async function mountCapture() {
  let renderer!: ReactTestRenderer;
  await act(async () => { renderer = create(React.createElement(Capture)); });
  await act(async () => { renderer.root.findByType('CameraView' as any).props.onCameraReady(); });
  return renderer;
}
async function run() {
  // Route parameters from an old seller session cannot activate inventory,
  // listing, multi-card processing or owner-only diagnostics in compact mode.
  params = { mode: 'inventory', flow: 'listing', binderId: 'binder-a' };
  let renderer = await mountCapture();
  assert.equal(renderer.root.findByProps({ accessibilityLabel: 'Use manual capture' }).props.accessibilityState.selected, true);
  assert.equal(renderer.root.findAllByProps({ accessibilityLabel: 'Private SigLIP recognition and capture dataset' }).length, 0);
  await act(async () => { renderer.root.findByProps({ accessibilityLabel: 'Scan Traditional Chinese (Taiwan) cards' }).props.onPress(); });
  assert.equal(renderer.root.findByProps({ accessibilityLabel: 'Scan Traditional Chinese (Taiwan) cards' }).props.style.minHeight, 44);
  await act(async () => { await renderer.root.findByProps({ accessibilityLabel: 'Capture card' }).props.onPress(); });
  assert.equal(photoCount, 1, 'actual capture handler invokes the camera');
  assert.equal(ocrCalls.length, 5, 'actual screen sends its five image regions through native OCR');
  assert.ok(ocrCalls.every((call) => call.script === 'Chinese'));
  assert.equal(searchCalls.length, 3, 'actual capture calls the real bounded lookup helper');
  assert.ok(searchCalls.every((call) => call.options.language === 'zh-tw' && call.options.limit === 30));
  const resultRoute = routes.at(-1);
  assert.equal(resultRoute.pathname, '/scan/result');
  assert.equal(resultRoute.params.intent, 'quick_collection');
  assert.equal(resultRoute.params.flow, undefined);
  assert.equal(resultRoute.params.binderId, 'binder-a');
  const cards = JSON.parse(resultRoute.params.cardsJson);
  assert.equal(cards[0].id, 'canonical-card');
  assert.equal(cards[0].language, 'zh-tw');
  assert.equal(cards[0].raw_data.language, 'zh-tw');
  assert.equal(cards[0].scan_confidence, null);
  assert.equal(cards[0].raw_data.stackr.canonical, true);
  assert.equal(ownershipWrites, 0, 'capture and candidate navigation create no holdings');
  await act(async () => renderer.unmount());

  params = resultRoute.params;
  await act(async () => { renderer = create(React.createElement(Result)); await tick(); });
  const choice = renderer.root.findByProps({ accessibilityLabel: 'Select Charizard ex, 151, number 199' });
  assert.equal(choice.props.accessibilityState.selected, false, 'even one OCR candidate requires an explicit review choice');
  await act(async () => { choice.props.onPress(); });
  assert.equal(renderer.root.findAllByProps({ label: 'Traditional Chinese (Taiwan)' }).length, 1, 'actual result language normalizer labels the accepted alias correctly');
  assert.equal(priceRequests, 0, 'a possible match starts no automatic quote request');
  assert.equal(ownershipWrites, 0, 'review mount creates no holdings');
  const rendered = renderer.root.findAllByType('Text' as any).map((node) => node.children.filter((child) => typeof child === 'string').join('')).join('\n');
  assert.doesNotMatch(rendered, /Market value unavailable/, 'the old unavailable panel must not contradict reviewed valuation');
  assert.equal(renderer.root.findByType('ScanCardValuation' as any).props.card.id, 'canonical-card');
  assert.equal(renderer.root.findByType('ScanCardValuation' as any).props.active, true);
  authLoading = true;
  await act(async () => renderer.update(React.createElement(Result)));
  assert.equal(renderer.root.findByType('ScanCardValuation' as any).props.active, false, 'pending auth hides the quote even when the user ID is unchanged');
  authLoading = false; authError = 'Could not verify account';
  await act(async () => renderer.update(React.createElement(Result)));
  assert.equal(renderer.root.findByType('ScanCardValuation' as any).props.active, false, 'failed auth hides the quote');
  authError = null;
  await act(async () => renderer.update(React.createElement(Result)));
  assert.match(rendered, /Finish, edition, condition, and grade have not been identified/);
  assert.doesNotMatch(rendered, /Add to Chase|Remove Chase|Match confidence|Select for listing|Central estimate/);
  assert.equal(renderer.root.findAllByProps({ accessibilityLabel: 'Add selected card to binder' }).length, 0, 'unresolved text scan cannot use the direct default-condition save');
  await act(async () => { renderer.root.findByProps({ accessibilityLabel: 'Open selected card details' }).props.onPress(); });
  assert.equal(routes.at(-1).pathname, '/card/[id]');
  assert.equal(routes.at(-1).params.id, 'canonical-card');
  assert.equal(routes.at(-1).params.language, 'zh-tw');
  assert.equal(ownershipWrites, 0, 'opening card details creates no holding');
  assert.match(rendered, /binder’s default condition/);

  // The actual local draft helper is used; no ownership service is called.
  authUserId = 'owner-a';
  await act(async () => { renderer.update(React.createElement(Result)); });
  await act(async () => {
    const open = renderer.root.findByProps({ accessibilityLabel: 'Review collection add' }).props.onPress;
    await Promise.all([open(), open()]);
  });
  assert.equal(draftCalls.length, 1, 'duplicate taps prepare one account-scoped review');
  assert.equal(draftCalls[0].userId, 'owner-a');
  assert.equal(draftCalls[0].card.cardId, 'canonical-card');
  assert.equal(draftCalls[0].card.setId, 'canonical-set');
  assert.equal(draftCalls[0].card.language, 'zh-tw');
  for (const field of ['condition', 'grade', 'finish', 'variant', 'editionHint']) assert.equal(field in draftCalls[0].card, false);
  assert.equal(routes.at(-1).pathname, '/collection/add-card');
  const storedDraft = JSON.parse(draftStorage.get('stackr:manual-collection-review:v1:owner-a')!);
  assert.equal(storedDraft.id, routes.at(-1).params.draftId);
  assert.equal(storedDraft.state, 'review');
  assert.equal(storedDraft.binderId, null);
  assert.equal(ownershipWrites, 0);

  authUserId = null;
  authLookup = async () => ({ data: { user: null }, error: { name: 'AuthSessionMissingError', message: 'Auth session missing' } });
  await act(async () => { renderer.update(React.createElement(Result)); });
  await act(async () => { await renderer.root.findByProps({ accessibilityLabel: 'Review collection add' }).props.onPress(); });
  assert.equal(draftCalls.length, 1, 'signed-out user creates no guessed-owner draft');
  assert.equal(alerts.at(-1)[0], 'Sign in to add cards');
  alerts.at(-1)[2].find((button: any) => button.text === 'Sign in').onPress();
  assert.equal(routes.at(-1), '/(auth)/login');

  authUserId = 'owner-a';
  authLookup = async () => ({ data: { user: { id: authUserId } }, error: null });
  draftStorage.clear(); draftWriteFails = true;
  await act(async () => { renderer.update(React.createElement(Result)); });
  const beforeFailedWrite = routes.length;
  await act(async () => { await renderer.root.findByProps({ accessibilityLabel: 'Review collection add' }).props.onPress(); });
  assert.equal(routes.length, beforeFailedWrite);
  assert.equal(alerts.at(-1)[0], 'Could not open collection review');
  assert.match(alerts.at(-1)[1], /storage full/);
  assert.equal(draftStorage.size, 0);
  draftWriteFails = false;

  let resolveAuth!: (value: any) => void;
  authLookup = () => new Promise((resolve) => { resolveAuth = resolve; });
  let stalePreparation!: Promise<void>;
  const beforeStaleDraft = draftCalls.length;
  await act(async () => { stalePreparation = renderer.root.findByProps({ accessibilityLabel: 'Review collection add' }).props.onPress(); await tick(); });
  authUserId = 'owner-b';
  await act(async () => { renderer.update(React.createElement(Result)); });
  await act(async () => { resolveAuth({ data: { user: { id: 'owner-a' } }, error: null }); await stalePreparation; });
  assert.equal(draftCalls.length, beforeStaleDraft, 'late auth for a previous account cannot prepare a draft');
  assert.equal(routes.length, beforeFailedWrite);
  assert.equal(ownershipWrites, 0);
  authLookup = async () => ({ data: { user: authUserId ? { id: authUserId } : null }, error: null });
  appCapabilities.cardValuation = true;
  await act(async () => { renderer.update(React.createElement(Result)); });
  assert.equal(priceRequests, 0, 'a valuation switch cannot turn unresolved finish into a default quote');
  appCapabilities.cardValuation = false;
  feedbackSaveFails = true;
  await act(async () => { await renderer.root.findByProps({ accessibilityLabel: 'Reject selected match' }).props.onPress(); });
  assert.equal(renderer.root.findByProps({ accessibilityLabel: 'Select Charizard ex, 151, number 199' }).props.accessibilityState.selected, false);
  assert.equal(alerts.at(-1)[0], 'Match rejected');
  assert.match(alerts.at(-1)[1], /Feedback could not be saved/);
  feedbackSaveFails = false;
  await act(async () => { renderer.root.findByProps({ accessibilityLabel: 'Select Charizard ex, 151, number 199' }).props.onPress(); });
  await act(async () => { await renderer.root.findByProps({ accessibilityLabel: 'Reject selected match' }).props.onPress(); });
  assert.equal(alerts.at(-1)[0], 'Feedback saved on this device');
  assert.match(alerts.at(-1)[1], /does not change scan matching automatically/);
  assert.equal(feedbackRecords.at(-1).predictedIdentity.variant, null, 'rarity and catalogue defaults do not become asserted physical finish');
  await act(async () => { renderer.root.findByType('BackButton' as any).props.onPress(); });
  assert.equal(ownershipWrites, 0, 'cancelling review does not add a holding');
  await act(async () => renderer.unmount());

  params = {};
  let pendingOptions: any;
  transport = async (_query, options) => { pendingOptions = options; return never(); };
  renderer = await mountCapture();
  let pendingCapture!: Promise<void>;
  await act(async () => { pendingCapture = renderer.root.findByProps({ accessibilityLabel: 'Capture card' }).props.onPress(); await tick(); });
  assert.ok(pendingOptions, 'capture reached the pending catalogue transport');
  assert.equal(renderer.root.findByProps({ accessibilityLabel: 'Use manual capture' }).props.disabled, true);
  assert.equal(renderer.root.findByProps({ accessibilityLabel: 'Switch camera' }).props.disabled, true);
  await act(async () => {
    // Exercise handlers directly as well as their disabled affordances.
    renderer.root.findByProps({ accessibilityLabel: 'Use manual capture' }).props.onPress();
    renderer.root.findByProps({ accessibilityLabel: 'Use auto scan' }).props.onPress();
    renderer.root.findByProps({ accessibilityLabel: 'Switch camera' }).props.onPress();
    renderer.root.findByProps({ accessibilityLabel: 'Scan Japanese cards' }).props.onPress();
  });
  assert.equal(renderer.root.findByProps({ accessibilityLabel: 'Scan English cards' }).props.accessibilityState.selected, true, 'in-flight capture cannot silently change language');
  assert.equal(renderer.root.findByType('CameraView' as any).props.facing, 'back');
  assert.equal(renderer.root.findByProps({ accessibilityLabel: 'Capture card' }).props.disabled, true, 'mode reset cannot unlock a pending capture');
  const countBeforeCancel = routes.length;
  await act(async () => { renderer.root.findByProps({ accessibilityLabel: 'Close scanner' }).props.onPress(); await pendingCapture; });
  assert.equal(pendingOptions.signal.aborted, true);
  pendingOptions.onCanonicalResults([catalogueCard('late-card', 'en')]);
  assert.equal(routes.length, countBeforeCancel + 1, 'cancel navigates once and late catalogue work cannot reopen results');
  assert.equal(ownershipWrites, 0);
  await act(async () => renderer.unmount());

  transport = async () => { throw new Error('Application not found'); };
  renderer = await mountCapture();
  const beforeUnavailable = routes.length;
  await act(async () => { await renderer.root.findByProps({ accessibilityLabel: 'Capture card' }).props.onPress(); });
  assert.equal(routes.length, beforeUnavailable, 'API outage never navigates to a fake candidate');
  assert.match(JSON.stringify(alerts.at(-1)), /catalogue could not be reached/);
  assert.equal(renderer.root.findByProps({ accessibilityLabel: 'Capture card' }).props.disabled, false, 'failed request leaves capture retryable');
  await act(async () => renderer.unmount());
  console.log('Collector capture/result runtime: camera→script OCR→bounded canonical review, commerce/price isolation, cancellation, unavailable retry and no automatic ownership passed.');
}
void run().catch((error) => { console.error(error); process.exitCode = 1; });
