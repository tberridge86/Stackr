import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import Renderer, { act } from 'react-test-renderer';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const defer = () => { let resolve; const promise = new Promise(yes => { resolve = yes; }); return { promise, resolve }; };
const passthrough = ({ children }) => children;
function compile(source, file) {
  return ts.transpileModule(source, { fileName: file, compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
    jsx: ts.JsxEmit.React, esModuleInterop: true,
  } }).outputText;
}
function load(file, dependencies, extra = '') {
  const module = { exports: {} };
  vm.runInNewContext(compile(fs.readFileSync(file, 'utf8'), file) + extra, {
    module, exports: module.exports, React, require(id) {
      if (!(id in dependencies)) throw new Error('Unexpected runtime import: ' + id + ' in ' + file);
      return dependencies[id];
    }, AbortController, Promise, Map, Set, Date, setTimeout, clearTimeout, console,
    requestAnimationFrame: callback => setTimeout(callback, 0), cancelAnimationFrame: clearTimeout,
  }, { filename: file });
  return module.exports;
}
const policy = load('lib/appCapabilities.ts', {});
assert.equal(policy.CORE_COLLECTION_MODE, true);
assert.deepEqual({ ...policy.APP_CAPABILITIES }, {
  commerce: false, community: false, collectorScanning: true,
  cardValuation: false, corocoroCollections: true,
});
assert.ok(Object.isFrozen(policy.APP_CAPABILITIES), 'release capabilities cannot be changed by a caller');
const theme = { colors: { bg: '#fff', card: '#fff', text: '#111', primary: '#6344a0', border: '#ddd' } };
const navModes = [], activeScreens = [], activeTabs = [], navigationPresses = [];
const navigationContext = load('lib/stackrNavigationContext.ts', {});
const Stack = ({ children }) => children;
Stack.Protected = ({ guard, children }) => guard ? children : null;
Stack.Screen = props => { activeScreens.push(props.name); return null; };
const Tabs = ({ children }) => children;
Tabs.Protected = Stack.Protected;
Tabs.Screen = props => { activeTabs.push(props); return null; };
const shellDependencies = {
  react: React,
  'react-native-gesture-handler': { GestureHandlerRootView: passthrough },
  'expo-router': { Stack, router: { push(route) { navigationPresses.push(route); } }, usePathname: () => '/', useRootNavigationState: () => ({}) },
  'expo-status-bar': { StatusBar: () => null },
  './app-mode-context': { AppModeProvider: passthrough, useAppMode: () => ({ mode: 'seller' }) },
  './theme-context': { useTheme: () => ({ theme }) },
  'react-native': { KeyboardAvoidingView: passthrough, Platform: { OS: 'ios' }, TouchableOpacity: 'Button', View: passthrough },
  './Text': { Text: 'Text' }, 'react-native-safe-area-context': { useSafeAreaInsets: () => ({ bottom: 0 }) },
  '../lib/appCapabilities': policy, './StackrPopupProvider': { StackrPopupProvider: passthrough },
  './StackrBackdrop': { StackrBackdrop: () => null },
  './StackrNavigationIcon': { StackrNavigationIcon: () => null },
  '../lib/typography': { typeScale: {} },
  '../lib/routes': load('lib/routes.ts', {}),
  '../lib/stackrNavigationContext': { ...navigationContext, resolveActiveStackrTab: (p, mode, state) => { navModes.push(mode); return navigationContext.resolveActiveStackrTab(p, mode, state); } },
  '../lib/stackrSizing': { stackrTabBarSizes: { secondaryFrame: 32, barHeightIos: 80, paddingBottomIos: 5 } },
  '../lib/haptics': { stackrHaptics: { selection() {} } },
  './CardInspectionProvider': { CardInspectionProvider: passthrough },
  './StartupReadySignal': { StartupReadySignal: () => null },
};
const shell = load('components/StackrAppShell.tsx', shellDependencies);
let app;
await act(async () => { app = Renderer.create(React.createElement(shell.default, { startupVisible: false, onReady() {} })); });
assert.deepEqual([...new Set(activeScreens)].sort(), [...policy.CORE_STACK_ROUTES, 'corocoro',
  'scan', 'scan/index', 'scan/camera', 'scan/card-camera', 'scan/result', 'scan/binder-page-result', 'camera'].sort());
assert.equal(activeScreens.includes('scan'), true);
assert.equal(activeScreens.includes('product/[id]'), false);
assert.equal(activeScreens.includes('pokemon/[id]'), true, 'the binder Pokédex keeps its existing Pokémon detail route');
const primaryButtons = app.root.findAll(node => node.type === 'Button');
assert.deepEqual(primaryButtons.map(node => node.props.accessibilityLabel), ['Cards', 'Binders', 'Scan']);
assert.equal(primaryButtons[1].props.accessibilityState.selected, true, 'the retained overview belongs to Binders');
await act(async () => { primaryButtons.forEach(button => button.props.onPress()); });
assert.deepEqual(navigationPresses, ['/(tabs)/search', '/(tabs)/binder', '/(tabs)/scan-hub']);
assert.ok(navModes.length && navModes.every(mode => mode === 'collector'), 'persisted seller state cannot alter core navigation');
await act(async () => app.unmount());
const tabDependencies = {
  react: React, 'expo-router': { Tabs }, '../../lib/appCapabilities': policy,
  '../../components/StackrFunctionalIcon': { StackrFunctionalIcon: () => null },
  '../../components/theme-context': { useTheme: () => ({ theme }) },
  '../../lib/stackrIcons': { stackrIcons: {} }, '../../components/StackrScreen': { StackrCardActionIcon: () => null },
  '../../lib/stackrSizing': { stackrTabBarSizes: {} },
};
const tabs = load('app/(tabs)/_layout.tsx', tabDependencies);
await act(async () => { app = Renderer.create(React.createElement(tabs.default)); });
assert.deepEqual(activeTabs.map(tab => tab.name).sort(), ['binder', 'explore', 'index', 'pokedex', 'scan-hub', 'search']);
assert.equal(activeTabs.find(tab => tab.name === 'index').options.href, null, 'collection overview is a secondary screen');
assert.equal(activeTabs.find(tab => tab.name === 'pokedex').options.href, null, 'Pokédex remains a Binder child rather than a primary tab');
await act(async () => app.unmount());

// Exercise the real shell and tab guards under independent release-readiness
// settings. This does not claim that the disabled engines or price service work.
for (const scenario of [
  { name: 'all optional paths held', patch: { collectorScanning: false, corocoroCollections: false }, scan: false, prices: false, issues: false },
  { name: 'collector scanner only', patch: { collectorScanning: true }, scan: true, prices: false, issues: true },
  { name: 'valuation only', patch: { collectorScanning: false, cardValuation: true }, scan: false, prices: true, issues: true },
  { name: 'scanner and valuation without commerce', patch: { collectorScanning: true, cardValuation: true }, scan: true, prices: true, issues: true },
]) {
  const capabilities = { ...policy.APP_CAPABILITIES, ...scenario.patch };
  const isolatedPolicy = {
    ...policy,
    // A presentation change cannot bypass release capability boundaries.
    CORE_COLLECTION_MODE: false,
    APP_CAPABILITIES: capabilities,
    isStackRouteEnabled: name => policy.isStackRouteEnabled(name, capabilities),
    isTabRouteEnabled: name => policy.isTabRouteEnabled(name, capabilities),
    isCollectorTabEnabled: key => policy.isCollectorTabEnabled(key, capabilities),
  };
  activeScreens.length = 0;
  activeTabs.length = 0;
  navModes.length = 0;
  const candidateShell = load('components/StackrAppShell.tsx', { ...shellDependencies, '../lib/appCapabilities': isolatedPolicy });
  await act(async () => { app = Renderer.create(React.createElement(candidateShell.default, { startupVisible: false, onReady() {} })); });
  const enabledScreens = new Set(activeScreens);
  for (const name of ['scan', 'scan/index', 'scan/camera', 'scan/result', 'scan/binder-page-result', 'camera']) {
    assert.equal(enabledScreens.has(name), scenario.scan, scenario.name + ': ' + name);
  }
  for (const name of ['prices/index', 'value-history']) assert.equal(enabledScreens.has(name), scenario.prices, scenario.name + ': ' + name);
  assert.equal(enabledScreens.has('corocoro'), scenario.issues, scenario.name);
  for (const name of ['product/[id]', 'marketplace', 'listing/new', 'seller/index', 'offer/new', 'orders', 'price-builder/index',
    'community/index', 'scan/owner', 'scan/diagnostics', 'admin/recognition-feedback']) {
    assert.equal(enabledScreens.has(name), false, scenario.name + ' must not activate ' + name);
  }
  assert.deepEqual(app.root.findAll(node => node.type === 'Button').map(node => node.props.accessibilityLabel).sort(),
    (scenario.scan ? ['Cards', 'Binders', 'Scan'] : ['Cards', 'Binders']).sort());
  assert.ok(navModes.length && navModes.every(mode => mode === 'collector'), 'saved seller mode cannot enable commerce');
  await act(async () => app.unmount());
  const candidateTabs = load('app/(tabs)/_layout.tsx', { ...tabDependencies, '../../lib/appCapabilities': isolatedPolicy });
  await act(async () => { app = Renderer.create(React.createElement(candidateTabs.default)); });
  assert.equal(activeTabs.some(tab => tab.name === 'scan-hub'), scenario.scan, scenario.name);
  for (const name of ['market', 'inventory', 'trade', 'community/index', 'profile']) {
    assert.equal(activeTabs.some(tab => tab.name === name), false, scenario.name + ': ' + name);
  }
  await act(async () => app.unmount());
}

const everyCapability = Object.fromEntries(Object.keys(policy.APP_CAPABILITIES).map(key => [key, true]));
for (const name of ['unknown', 'scan/owner', 'scan/diagnostics', 'admin/recognition-feedback']) {
  assert.equal(policy.isStackRouteEnabled(name, everyCapability), false, 'owner/diagnostic routes require their own future release decision');
}
assert.equal(policy.isTabRouteEnabled('unknown', everyCapability), false);
assert.equal(policy.isCollectorTabEnabled('unknown', everyCapability), false);

// Render the actual Binder main JSX, including its loading and reorder branches.
// The secondary destinations must not depend on a successful private-data read.
const binderSource = fs.readFileSync('app/(tabs)/binder.tsx', 'utf8');
const binderAst = ts.createSourceFile('binder.tsx', binderSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let shortcutDeclaration, binderRenderExpression;
function findBinderRender(node) {
  if (ts.isVariableDeclaration(node) && node.name.getText(binderAst) === 'COLLECTION_VAULT_SHORTCUTS') {
    shortcutDeclaration = 'const ' + node.getText(binderAst) + ';';
  }
  if (ts.isFunctionDeclaration(node) && node.name?.text === 'BinderLibraryScreen') {
    binderRenderExpression = node.body.statements.findLast(ts.isReturnStatement)?.expression?.getText(binderAst);
  }
  ts.forEachChild(node, findBinderRender);
}
findBinderRender(binderAst);
assert.ok(shortcutDeclaration && binderRenderExpression, 'test the actual Binder main render');
for (const scenario of [
  { name: 'loaded library', core: true },
  { name: 'pending binder facts', core: true, loading: true },
  { name: 'pending sign-in check', core: true, authLoading: true },
  { name: 'failed binder facts', core: true, error: 'Collection details unavailable. Try again.' },
  { name: 'legacy presentation', core: false },
  { name: 'saved read-only library', core: true, readOnly: true },
  { name: 'reordering library', core: true, reorder: true },
  { name: 'reordering while facts reload', core: true, reorder: true, loading: true },
]) {
  const pushed = [], reloads = [];
  const expected = scenario.readOnly || scenario.reorder ? []
    : scenario.core ? ['Overview', 'Discover Sets', 'Pokédex']
      : ['Overview', 'Discover Sets', 'Pokédex', 'Duplicates'];
  const context = { React, View: passthrough, SafeAreaView: passthrough, Text: 'Text', TouchableOpacity: 'Button',
    ActivityIndicator: 'Loading', CORE_COLLECTION_MODE: scenario.core, APP_CAPABILITIES: policy.APP_CAPABILITIES,
    savedReadOnly: Boolean(scenario.readOnly), savedReadOnlyMessage: null, reorderMode: Boolean(scenario.reorder),
    loading: Boolean(scenario.loading), libraryError: scenario.error ?? null,
    auth: { loading: Boolean(scenario.authLoading), error: null }, activeAccountId: scenario.authLoading ? null : 'owner-a',
    profile: null, visibleBinders: [], theme, PADDING: 16, GAP: 10, COLUMNS: 3, sortOpen: false, sortBy: 'recent',
    SORT_OPTIONS: [], currentSortLabel: 'Recent', STACKR_ICON_OUTLINE: '#111',
    handleScanCard() {}, setSortOpen() {}, setReorderMode() {},
    StackrPageTitle: 'PageTitle', StackrProfileAvatar: 'Avatar', FeatureTipGate: 'FeatureTip',
    StackrBinderButton: 'BinderButton', StackrNavigationIcon: 'NavigationIcon', Ionicons: 'Icon',
    StackrBrowseFilterSheet: passthrough, StackrBrowseFilterGroup: 'SortChoices', RefreshControl: 'RefreshControl',
    EmptyStateCard: 'EmptyState', BINDER_MODE_BADGE_SOURCES: {},
    FlatList: ({ ListHeaderComponent, ListEmptyComponent }) => React.createElement('BinderGrid', null, ListHeaderComponent, ListEmptyComponent),
    DraggableFlatList: 'ReorderList', stackrListPerformance: { cardGrid: () => ({}) }, stackrTabContentPadding: { standard: 80 },
    stackrIcons: new Proxy({}, { get: () => ({}) }),
    CollectionVaultShortcutButton: props => React.createElement('Shortcut', props),
    router: { push: route => pushed.push(route) }, load: force => reloads.push(force), require: () => ({}),
  };
  const screen = vm.runInNewContext(compile(shortcutDeclaration + '\n(' + binderRenderExpression + ')', 'binder-render.tsx'), context);
  await act(async () => { app = Renderer.create(screen); });
  const shortcuts = app.root.findAllByType('Shortcut');
  assert.deepEqual(shortcuts.map(shortcut => shortcut.props.label), expected, scenario.name);
  const pending = Boolean(scenario.loading || scenario.authLoading);
  assert.equal(app.root.findAllByType('Loading').length, pending ? 1 : 0, scenario.name + ': original loading branch remains');
  assert.equal(app.root.findAllByType('BinderGrid').length, !pending && !scenario.reorder ? 1 : 0, scenario.name + ': original grid branch remains');
  if (scenario.core && expected.length) {
    await act(async () => { shortcuts.forEach(shortcut => shortcut.props.onPress()); });
    assert.deepEqual(pushed, ['/(tabs)', '/(tabs)/explore', '/(tabs)/pokedex'], scenario.name);
  }
  if (scenario.error) {
    await act(async () => { app.root.findByProps({ accessibilityLabel: 'Retry collection details' }).props.onPress(); });
    assert.deepEqual(reloads, [true], 'a failed library retains its existing forced retry action');
  }
  await act(async () => app.unmount());
}

// Every filesystem stack route must have an explicit protected declaration.
const shellSource = fs.readFileSync('components/StackrAppShell.tsx', 'utf8');
const declared = new Set([...shellSource.matchAll(/<Stack\.Screen name="([^"]+)"/g)].map(match => match[1]));
function routes(dir, prefix = '') {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(item => {
    const name = prefix + item.name;
    if (name.startsWith('(tabs)/')) return [];
    if (item.isDirectory()) return routes(path.join(dir, item.name), name + '/');
    return name.endsWith('.tsx') && !name.endsWith('_layout.tsx') ? [name.slice(0, -4)] : [];
  });
}
for (const route of routes('app')) assert.ok(declared.has(route), 'unprotected route: ' + route);


// Render the actual root while fonts are pending: core shell is usable without
// mounting video or profile loading, while account setup retains its provider.
let pathname = '/', profileReads = 0, videoMounts = 0, shellMounts = 0;
const AnimatedValue = class { stopAnimation() {} };
const rootModule = load('app/_layout.tsx', {
  react: React, 'expo-router': { usePathname: () => pathname },
  'expo-status-bar': { StatusBar: () => null },
  'react-native': { Animated: { Value: AnimatedValue, View: passthrough, timing: () => ({ start() {} }) },
    Platform: { OS: 'ios' }, Text: function Text() {}, TextInput: function TextInput() {}, View: passthrough },
  'expo-splash-screen': { preventAutoHideAsync: async () => {}, hideAsync: async () => {} },
  '@expo-google-fonts/inter': { useFonts: () => [false, null] },
  '../components/auth-context': { AuthProvider: passthrough },
  '../components/profile-context': { ProfileProvider: ({ children, enabled }) => { if (enabled) profileReads++; return children; } },
  '../components/theme-context': { ThemeProvider: passthrough },
  '../components/StackrSafeAreaBoundary': { StackrSafeAreaBoundary: passthrough },
  '../components/StackrQueryProvider': { StackrQueryProvider: passthrough },
  '../components/StackrLoadingScreen': { StackrLoadingScreen: () => null },
  '../components/StackrStartupVideo': { StackrStartupVideo: () => { videoMounts++; return null; }, STARTUP_VIDEO_TIMEOUT_MS: 9000 },
  '../components/StackrAppShell': { __esModule: true, default: () => { React.useEffect(() => { shellMounts++; }, []); return null; } },
  '../lib/appCapabilities': policy, '../lib/typography': { stackrFonts: {} },
  '../lib/haptics': { hydrateStackrHapticsPreference() {} },
  '../lib/runtimeFetchDiagnostics': { installRuntimeFetchDiagnostics() {} },
  '../lib/startup': { FONT_LOAD_TIMEOUT_MS: 5000 }, '../lib/theme': { lightTheme: theme },
  '../lib/performance': { markStartupPhase() {} },
});
await act(async () => { app = Renderer.create(React.createElement(rootModule.default)); await tick(); });
assert.ok(shellMounts > 0, 'pending fonts must not withhold core navigation');
assert.equal(profileReads, 0);
assert.equal(videoMounts, 0);
pathname = '/profile/setup';
await act(async () => { app.update(React.createElement(rootModule.default)); await tick(); });
assert.ok(profileReads > 0, 'account setup still enables the real profile context');
assert.equal(shellMounts, 1, 'account setup must preserve navigation and query state');
pathname = '/';
await act(async () => { app.update(React.createElement(rootModule.default)); await tick(); });
assert.equal(shellMounts, 1, 'returning Home must preserve navigation and query state');
assert.equal(videoMounts, 0);
await act(async () => app.unmount());
const destinations = [];
const indexModule = load('app/index.tsx', {
  react: React,
  'expo-router': { useRouter: () => ({ replace: value => destinations.push(value) }) },
  'react-native': { TouchableOpacity: 'Button', View: passthrough },
  'react-native-safe-area-context': { SafeAreaView: passthrough },
  '../components/auth-context': { useAuth: () => ({ user: null, loading: true, error: null, cachedReadSession: null }) },
  '../components/profile-context': { useProfile: () => ({ profile: null, loading: true, error: null }) },
  '../components/StackrLoadingScreen': { StackrLoadingScreen: () => null },
  '../components/Text': { Text: 'Text' }, '../components/theme-context': { useTheme: () => ({ theme }) },
  '../lib/binderLibraryCache': { isBinderLibraryOverviewForUser: () => false, readPersistedBinderOverview: async () => null },
  '../lib/startup': { resolveStartupDestination: () => { throw new Error('Legacy startup gate invoked'); } },
  '../lib/appCapabilities': policy,
});
await act(async () => { app = Renderer.create(React.createElement(indexModule.default)); });
assert.deepEqual(destinations, ['/(tabs)/search']);
await act(async () => app.unmount());


// Execute the actual Search source creation block, with providers that fail if invoked.
const searchSource = fs.readFileSync('app/(tabs)/search.tsx', 'utf8');
const start = searchSource.indexOf('    const shouldSearchProducts =');
const end = searchSource.indexOf('    const [correctionFirst', start);
assert.ok(start > 0 && end > start);
for (const category of ['cards', 'sets']) {
  const calls = { cards: 0, sets: 0 };
  const fail = name => () => { throw new Error('Disabled provider invoked: ' + name); };
  const context = {
    CORE_COLLECTION_MODE: true, category, trimmed: 'Pikachu booster box', primary: 'Pikachu',
    catalogueProductTypeFilter: undefined, listingProductTypeFilter: undefined, normalisedTerms: [], selectedLanguage: 'ja',
    force: false, requestId: 1, requestRef: { current: 1 }, pageLease: { signal: new AbortController().signal },
    canonicalCards: null, retrievalTrace: { phase() {} }, mapCardResults: rows => rows,
    productTypeMatchesIntent: () => true, isRawCardCategory: value => value === 'cards',
    correctPokemonNameQuery: async () => null, readCachedCanonicalSearch: async () => null,
    searchLocalPokemonCards: async (query, options) => { calls.cards++; assert.equal(options.limit, 120); return []; },
    searchSetsQuick: async () => { calls.sets++; return []; },
    searchMarketProducts: fail('products'), fetchListingSearchWithMedia: fail('listings'),
    supabase: { from: fail('profiles') }, Promise, Map,
  };
  const result = await vm.runInNewContext(compile('(async () => {' + searchSource.slice(start, end)
    + '\nreturn Promise.all([cardsPromise, setsPromise, productsPromise, profilesPromise, listingsPromise]); })()', 'search-block.ts'), context);
  assert.deepEqual(calls, category === 'cards' ? { cards: 1, sets: 0 } : { cards: 0, sets: 1 });
  assert.equal(result.length, 5);
}

// Extract and execute the real account action against stale/current account scenarios.
const accountSource = fs.readFileSync('features/settings/CoreAccountScreen.tsx', 'utf8');
const accountAst = ts.createSourceFile('Account.tsx', accountSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let action;
function visit(node) { if (ts.isFunctionDeclaration(node) && node.name?.text === 'signOut') action = node.getText(accountAst); ts.forEachChild(node, visit); }
visit(accountAst);
for (const scenario of ['current', 'stale-before-response', 'denied', 'already-busy']) {
  const calls = [], currentAccount = { current: 'A' };
  const context = {
    user: { id: 'A' }, currentAccount, busyRef: { current: scenario === 'already-busy' },
    setBusy() {}, supabase: { auth: {
      async getUser() { if (scenario === 'stale-before-response') currentAccount.current = 'B';
        return { data: { user: { id: 'A' } }, error: scenario === 'denied' ? new Error('Denied') : null }; },
      async signOut(options) { calls.push(options); return {}; },
    } }, refreshAuth: async () => {}, router: { replace() {} }, Alert: { alert() {} }, Error,
  };
  await vm.runInNewContext('(async () => {' + compile(action, 'action.ts') + '; await signOut();})()', context);
  assert.equal(calls.length, scenario === 'current' ? 1 : 0);
  if (calls.length) assert.equal(calls[0].scope, 'local');
}

// A canonical card renders before optional artwork settles; stale details cannot leak.
const requests = [];
let params = { id: 'card-A', language: 'ja' };
const cardModule = load('features/card/CoreCardDetailScreen.tsx', {
  react: React, 'react-native': { ScrollView: passthrough, View: passthrough },
  'expo-router': { router: { canGoBack: () => false, replace() {}, push() {} }, useLocalSearchParams: () => params },
  '../../components/StackrScreen': { StackrScreen: passthrough, StackrPageHeader: 'Header' },
  '../../components/StackrControls': { StackrButton: 'Button' }, '../../components/StackrImage': { StackrImage: 'CardImage' },
  '../../components/StackrLoadingIndicator': { StackrLoadingIndicator: () => null }, '../../components/Text': { Text: 'Text' },
  '../../components/theme-context': { useTheme: () => ({ theme }) },
  '../../lib/stackrDomainAdapter': { fetchStackrCard: (id, options) => { const pending = defer(); requests.push({ id, options, pending }); return pending.promise; } },
  '../../lib/cardArtworkPresentation': { getCardArtworkPresentation: () => undefined },
  '../../lib/stackrSizing': { stackrTabContentPadding: { standard: 136 } },
});
const card = (id, name) => ({ id, name, englishDisplayName: name, localName: 'ブロロン', language: 'ja', number: '060',
  images: { small: 'https://assets.stackrtcg.com/' + id + '/grid.png' }, set: { id: 'SV1S', name: 'Scarlet ex' } });
await act(async () => { app = Renderer.create(React.createElement(cardModule.default)); });
await act(async () => requests[0].options.onCanonicalCard(card('card-A', 'Varoom')));
assert.equal(app.root.findByType('Header').props.title, 'Varoom');
params = { id: 'card-B', language: 'ja' };
await act(async () => app.update(React.createElement(cardModule.default)));
assert.equal(requests[0].options.signal.aborted, true);
await act(async () => { requests[0].pending.resolve(card('card-A', 'Stale')); await tick(); });
assert.notEqual(app.root.findByType('Header').props.title, 'Stale');
await act(async () => requests[1].options.onCanonicalCard(card('card-B', 'Current')));
assert.equal(app.root.findByType('Header').props.title, 'Current');
assert.ok(app.root.findByType('CardImage').props.uri.endsWith('/card-B/grid.png'));
await act(async () => app.unmount());
console.log('PASS independent collector route capabilities, CoroCoro access, commerce isolation, source request suppression, local account action and canonical card race regressions');

