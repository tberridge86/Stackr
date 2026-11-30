import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import ts from 'typescript';
import * as imagePolicy from '../lib/tcgdexControlledCardReference';
import type * as DraftApi from '../lib/manualCollectionDraft';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
function load(file: string, dependencies: Record<string, unknown>) {
  const module = { exports: {} as Record<string, any> };
  runInNewContext(ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText, { module, exports: module.exports, console,
    require(name: string) { assert.ok(name in dependencies, `Unexpected review dependency ${name}`); return dependencies[name]; },
  });
  return module.exports;
}
const textChildren = (children: React.ReactNode) => React.Children.toArray(children)
  .filter((child) => typeof child === 'string' || typeof child === 'number').join('');

async function harness() {
  const storage = new Map<string, string>();
  const pendingReads = new Map<string, ReturnType<typeof deferred<string | null>>>();
  const readLog: string[] = [];
  const drafts = load('lib/manualCollectionDraft.ts', {
    '@react-native-async-storage/async-storage': {
      async getItem(key: string) {
        readLog.push(key);
        const pending = pendingReads.get(key);
        if (pending) { pendingReads.delete(key); return pending.promise; }
        return storage.get(key) ?? null;
      },
      async setItem(key: string, value: string) { storage.set(key, value); },
      async removeItem(key: string) { storage.delete(key); },
    },
    './tcgdexControlledCardReference': imagePolicy,
  }) as typeof DraftApi;
  const initial = new Map<string, DraftApi.ManualCollectionDraft>();
  for (const owner of ['owner-a', 'owner-b']) {
    initial.set(owner, await drafts.createManualCollectionDraft(owner, {
      cardId: `${owner}-card`, setId: `${owner}-set`, language: 'zh-tw',
      cardName: `${owner} card`, cardNumber: '199', setName: `${owner} set`,
    }));
  }
  readLog.length = 0;
  let auth = { user: { id: 'owner-a' } as { id: string } | null, loading: false, error: null as string | null };
  let serverOwner: string | null = 'owner-a';
  let draftId = initial.get('owner-a')!.id;
  let nextAuth: ReturnType<typeof deferred<any>> | null = null;
  let authCalls = 0;
  let refreshCalls = 0;
  const binderRows = (owner: string) => [{ id: `${owner}-binder`, user_id: owner, name: `${owner} private binder`, default_condition: 'Lightly Played' }];
  const pendingBinders = new Map<string, ReturnType<typeof deferred<any[]>>>();
  const saveRequests: { binderId: string; cards: any[]; options: unknown }[] = [];
  const renderedText: string[] = [];
  const routes: unknown[] = [];
  const Review = load('app/collection/add-card.tsx', {
    react: React,
    'expo-router': {
      Stack: { Screen: 'StackScreen' },
      router: { canGoBack: () => false, replace: (route: unknown) => routes.push(route), push: (route: unknown) => routes.push(route) },
      useLocalSearchParams: () => ({ draftId }),
      useFocusEffect: (effect: () => void | (() => void)) => React.useEffect(effect, [effect]),
    },
    '@react-navigation/native': { usePreventRemove() {} },
    'react-native': { ScrollView: 'ScrollView', TouchableOpacity: 'Button', View: 'View', Alert: { alert() {} } },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    '../../components/StackrLoadingIndicator': { StackrLoadingIndicator: 'Loading' },
    '../../components/Text': { Text: (props: { children?: React.ReactNode }) => {
      // Capture every render, including those before passive effect cleanup.
      renderedText.push(textChildren(props.children));
      return React.createElement('Text', props, props.children);
    } },
    '../../components/StackrBackButton': { StackrBackButton: 'BackButton' },
    '../../components/theme-context': { useTheme: () => ({ theme: { colors: {} } }) },
    '../../components/auth-context': { useAuth: () => ({ ...auth, refreshAuth: async () => { refreshCalls += 1; } }) },
    '../../lib/binders': { fetchBinders: async () => {
      const owner = serverOwner ?? '';
      const pending = pendingBinders.get(owner);
      if (pending) { pendingBinders.delete(owner); return pending.promise; }
      return [...binderRows(owner), ...binderRows('unrelated-owner')];
    } },
    '../../lib/supabase': { supabase: {
      auth: { getUser: async () => {
        authCalls += 1;
        if (nextAuth) { const pending = nextAuth; nextAuth = null; return pending.promise; }
        return { data: { user: serverOwner ? { id: serverOwner } : null }, error: null };
      } },
      from() { throw new Error('The review must use the existing collection save boundary.'); },
    } },
    '../../lib/manualCollectionDraft': drafts,
    '../../lib/collectionBatch': {
      createCollectionBatchRequestKey: (input: unknown) => JSON.stringify(input),
      persistVerifiedCollectionBatchRecoveryIntent: async (input: unknown) => input,
      resumeOwnedCardBatchToBinder: async (binderId: string, cards: any[], options: unknown) => {
        saveRequests.push({ binderId, cards, options }); return {};
      },
    },
  }).default;
  let renderer!: ReactTestRenderer;
  return {
    drafts, initial, storage, readLog, saveRequests, renderedText, routes,
    get authCalls() { return authCalls; }, get refreshCalls() { return refreshCalls; },
    async mount() { await act(async () => { renderer = create(React.createElement(Review)); await tick(); }); },
    async setAuth(owner: string | null, options: { loading?: boolean; error?: string } = {}) {
      auth = { user: owner ? { id: owner } : null, loading: options.loading ?? false, error: options.error ?? null };
      serverOwner = owner;
      if (owner) draftId = initial.get(owner)!.id;
      renderedText.length = 0;
      await act(async () => { renderer.update(React.createElement(Review)); await tick(); });
    },
    setServerOwner(owner: string | null) { serverOwner = owner; },
    text() { return renderer.root.findAllByType('Text' as any).map((node) => textChildren(node.props.children)).join('\n'); },
    button(label: string) {
      const button = renderer.root.findAllByType('Button' as any).find((node) =>
        node.findAllByType('Text' as any).some((child) => textChildren(child.props.children) === label));
      assert.ok(button, `Missing review button: ${label}`);
      return button;
    },
    async press(label: string) { await act(async () => { this.button(label).props.onPress(); await tick(); }); },
    delayRead(owner: string) {
      const key = `stackr:manual-collection-review:v1:${owner}`;
      const pending = deferred<string | null>();
      pendingReads.set(key, pending);
      return () => pending.resolve(storage.get(key) ?? null);
    },
    delayBinders(owner: string) {
      const pending = deferred<any[]>(); pendingBinders.set(owner, pending);
      return () => pending.resolve(binderRows(owner));
    },
    delayAuth() { const pending = deferred<any>(); nextAuth = pending; return pending; },
    async settle() { await act(async () => { await tick(); }); },
    async close() { await act(async () => renderer.unmount()); },
  };
}

async function main() {
  const h = await harness();
  await h.mount();
  assert.match(h.text(), /owner-a card/);
  assert.match(h.text(), /owner-a private binder/);
  assert.doesNotMatch(h.text(), /unrelated-owner/, 'only the authenticated owner’s destinations may render');
  assert.match(h.text(), /New entries use the binder’s default condition/);
  assert.equal(h.button('Confirm and add 1').props.disabled, true, 'no binder is silently chosen');
  await h.press('owner-a private binder');
  assert.equal(h.saveRequests.length, 0, 'selecting a destination only updates the local review');
  const oldSave = h.button('Confirm and add 1').props.onPress;

  await h.setAuth('owner-b');
  assert.doesNotMatch(h.renderedText.join('\n'), /owner-a/, 'account A is hidden in every render before and after effects');
  assert.match(h.text(), /owner-b private binder/);
  await act(async () => { oldSave(); await tick(); });
  assert.equal(h.saveRequests.length, 0, 'a held account A save still checks the authoritative current owner');

  const callsBeforePending = h.authCalls;
  await h.setAuth('owner-b', { loading: true });
  assert.doesNotMatch(h.renderedText.join('\n'), /owner-[ab]/, 'pending authentication renders no cached private data');
  assert.match(h.text(), /Checking your sign-in/);
  assert.equal(h.authCalls, callsBeforePending, 'pending authentication does not start private reads');
  await h.setAuth('owner-b', { error: 'Session check failed' });
  assert.doesNotMatch(h.renderedText.join('\n'), /owner-[ab]/);
  await h.press('Retry sign-in check');
  assert.equal(h.refreshCalls, 1);
  await h.setAuth(null);
  assert.doesNotMatch(h.renderedText.join('\n'), /owner-[ab]/, 'logout immediately removes the private review');
  await h.press('Sign in');
  assert.equal(h.routes.at(-1), '/(auth)/login');

  await h.setAuth('owner-a');
  h.setServerOwner('owner-b');
  await h.press('Confirm and add 1');
  assert.match(h.text(), /Sign in with the account that started this review/);
  assert.equal(h.saveRequests.length, 0);
  h.setServerOwner('owner-a');
  await h.press('Confirm and add 1');
  assert.equal(h.saveRequests.length, 1, 'only explicit final confirmation invokes the existing save protocol');
  assert.equal(h.saveRequests[0].binderId, 'owner-a-binder');
  assert.equal(h.saveRequests[0].cards[0].cardId, 'owner-a-card');
  assert.equal(h.saveRequests[0].cards[0].language, 'zh-tw');
  for (const field of ['condition', 'finish', 'grade', 'variant']) assert.equal(field in h.saveRequests[0].cards[0], false);
  assert.equal((await h.drafts.loadManualCollectionDraft('owner-a'))?.state, 'saved');
  await h.close();

  const delayed = await harness();
  const releaseDraft = delayed.delayRead('owner-a');
  const releaseBinders = delayed.delayBinders('owner-a');
  await delayed.mount();
  await delayed.setAuth('owner-b');
  assert.match(delayed.text(), /owner-b card/);
  await act(async () => { releaseDraft(); releaseBinders(); await tick(); });
  assert.doesNotMatch(delayed.renderedText.join('\n'), /owner-a/, 'late account A disk and binder reads cannot repaint account B');
  assert.match(delayed.text(), /owner-b private binder/);
  await delayed.close();

  const delayedAuth = await harness();
  const authReply = delayedAuth.delayAuth();
  await delayedAuth.mount();
  await delayedAuth.setAuth('owner-b');
  await act(async () => { authReply.resolve({ data: { user: { id: 'owner-a' } }, error: null }); await tick(); });
  assert.equal(delayedAuth.readLog.some((key) => key.endsWith(':owner-a')), false, 'stale account validation cannot even start the previous owner’s local read');
  assert.doesNotMatch(delayedAuth.renderedText.join('\n'), /owner-a/);
  await delayedAuth.close();
  console.log('Manual collection review runtime: immediate account masking, pending/logout isolation, stale auth/data rejection and explicit owner-checked save passed.');
}

void main().catch((error) => { console.error(error); process.exitCode = 1; });
