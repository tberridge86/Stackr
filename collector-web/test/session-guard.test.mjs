import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { Script, createContext } from 'node:vm';
import * as collectionModel from '../src/model.js';
import * as checklistView from '../src/checklist-view.js';
import { createSessionGuard } from '../src/session-guard.js';

const A = 'a'.repeat(64);
const B = 'b'.repeat(64);
function opened(scope = A) {
  const guard = createSessionGuard();
  assert.equal(guard.acceptCheck(guard.beginCheck(), scope), true);
  return guard;
}

test('no ticket or write before a valid private Site session is accepted', () => {
  const guard = createSessionGuard();
  assert.throws(() => guard.capture(), /not ready/);
  assert.equal(guard.acceptCheck(0, A), false, 'only a begun check may authorize a scope');
  assert.equal(guard.canCommit({}, A), false);
  const token = guard.beginCheck();
  assert.equal(guard.acceptCheck(token, ''), false);
  assert.equal(guard.snapshot().ready, false);
  assert.equal(guard.acceptCheck(token, A), false, 'the failed epoch cannot be revived by a late result');
});

test('immutable tickets bind scope, exact local key and epoch', () => {
  const guard = opened();
  const ticket = guard.capture();
  assert.equal(Object.isFrozen(ticket), true);
  assert.equal(ticket.scope, A);
  assert.equal(ticket.key, `stackr-collector:v1:${A}`);
  assert.equal(guard.canCommit(ticket, A), true);
  assert.equal(guard.canCommit(ticket, B), false);
  assert.equal(guard.canCommit(ticket, null), false);
  assert.equal(guard.isCurrent({ ...ticket }), false, 'caller-constructed tickets are not issued snapshots');
});

test('A save cannot enter B storage when B refresh wins during its verification', async () => {
  const guard = opened(A);
  const ticket = guard.capture();
  const writes = new Map();
  let completeRead;
  const verification = new Promise((resolve) => { completeRead = resolve; });
  const saving = (async () => {
    const verifiedScope = await verification;
    if (!guard.canCommit(ticket, verifiedScope)) return 'blocked';
    writes.set(ticket.key, 'A private collection');
    return 'saved';
  })();
  const token = guard.beginCheck();
  assert.equal(guard.acceptCheck(token, B), true);
  completeRead(B);
  assert.equal(await saving, 'blocked');
  assert.equal(writes.size, 0);
  assert.equal(guard.canCommit(guard.capture(), B), true);
});

test('stale session success or failure cannot replace a newer accepted account', () => {
  const guard = opened(A);
  const old = guard.beginCheck();
  const latest = guard.beginCheck();
  assert.equal(guard.acceptCheck(latest, B), true);
  assert.equal(guard.acceptCheck(latest, A), false, 'accepted check tokens are consumed');
  assert.equal(guard.acceptCheck(old, A), false);
  assert.equal(guard.failCheck(old), false);
  assert.equal(guard.snapshot().scope, B);
  assert.equal(guard.snapshot().ready, true);
});

test('focus/session masking invalidates old forms even when the same account returns', () => {
  const guard = opened();
  const form = guard.capture();
  const token = guard.beginCheck();
  assert.equal(guard.isCurrent(form), false);
  assert.throws(() => guard.capture(), /not ready/);
  assert.equal(guard.acceptCheck(token, A), true);
  assert.equal(guard.isCurrent(form), false);
  assert.throws(() => guard.assertCurrent(form), /Reopen/);
  assert.equal(guard.isCurrent(guard.capture()), true);
});

test('failed authentication leaves the guard blank, and delayed imports lose their ticket', () => {
  const guard = opened();
  const importTicket = guard.capture();
  const token = guard.beginCheck();
  assert.equal(guard.failCheck(token), true);
  assert.deepEqual(guard.snapshot(), { epoch: token + 1, scope: null, ready: false });
  assert.equal(guard.canCommit(importTicket, A), false);
  assert.equal(guard.acceptCheck(token, A), false);
  assert.throws(() => guard.assertCurrent(importTicket), /Reopen/);
});

test('explicit invalidation closes all currently issued actions without erasing saved data', () => {
  const guard = opened();
  const ticket = guard.capture();
  const storage = new Map([[ticket.key, 'saved backup']]);
  guard.invalidate();
  assert.equal(guard.isCurrent(ticket), false);
  assert.equal(guard.snapshot().scope, null);
  assert.equal(storage.get(ticket.key), 'saved backup');
});

/** Execute the actual UI module, with only DOM/network/OCR platform boundaries controlled. */
async function uiHarness(t) {
  const nodes = new Map();
  function node(selector) {
    if (!nodes.has(selector)) nodes.set(selector, {
      innerHTML: '', textContent: '', hidden: false, open: false, dataset: {},
      classList: { toggle() {}, add() {}, remove() {} }, setAttribute() {}, removeAttribute() {},
      close() { this.open = false; }, showModal() { this.open = true; }, click() {},
      querySelector: (query) => node(query), querySelectorAll: () => [],
    });
    return nodes.get(selector);
  }
  const handlers = new Map();
  const storage = new Map();
  const writes = [];
  const requests = [];
  const photos = [];
  const revoked = [];
  const timers = new Set();
  const document = { visibilityState: 'visible', querySelector: node, querySelectorAll: () => [],
    addEventListener(type, handler) { handlers.set(type, [...(handlers.get(type) || []), handler]); },
    createElement: (tag) => node(tag),
  };
  let objectUrl = 0;
  class LocalURL extends URL {
    static createObjectURL() { return `blob:controlled-photo-${++objectUrl}`; }
    static revokeObjectURL(value) { revoked.push(value); }
  }
  const context = createContext({
    ...collectionModel, ...checklistView, createSessionGuard, document,
    readCardPhoto: (_file, options) => new Promise((resolve) => photos.push({ options, resolve })),
    findCandidates: async () => { throw new Error('Unexpected scanner lookup in account test.'); },
    SCAN_LANGUAGES: [], HTMLImageElement: class {},
    window: { addEventListener() {}, open() {} }, location: { hash: '' },
    navigator: { locks: { request: async (_key, callback) => callback() } },
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem(key, value) { writes.push({ key, value }); storage.set(key, value); },
    },
    fetch: (path) => {
      assert.equal(path, '/api/session', 'account tests must not call a catalogue or other service');
      return new Promise((resolve) => requests.push({ resolve }));
    },
    setTimeout: (callback, delay) => { const timer = setTimeout(callback, delay); timer.unref(); timers.add(timer); return timer; },
    clearTimeout: (timer) => { clearTimeout(timer); timers.delete(timer); },
    URL: LocalURL, URLSearchParams, AbortController, Blob, Response, DOMException, FormData, console,
  });
  const source = await readFile(new URL('../src/app.js', import.meta.url), 'utf8');
  const executable = source.replace(/^import .*;\r?\n/gm, '').replace(/\nawait start\(\);\s*$/, '\n');
  new Script(executable + `\n;globalThis.__ui = {
    refreshSession, persist, render, processPhoto, exportBackup,
    activate(id) { activeBinder=id; view='collection'; render(); },
    inspect() { return {state,scope,ready,pendingImport,photo:scan.photo,photoUrl:scan.photoUrl,scanName:scan.name}; }
  };`, { filename: 'collector-web/src/app.js' }).runInContext(context);
  t.after(() => { for (const timer of timers) clearTimeout(timer); });
  return {
    ui: context.__ui, node, storage, writes, requests, photos, revoked,
    async open(scope) {
      const opening = context.__ui.refreshSession();
      requests.shift().resolve(Response.json({ storageScope: scope }));
      await opening;
    },
    dispatchChange(target) { return handlers.get('change')[0]({ target }); },
  };
}
function privateState() {
  return { ...collectionModel.createState(), binders: [collectionModel.makeBinder({ name: 'A private binder' })] };
}

test('actual UI cannot save an A snapshot after its verification races a B refresh', async (t) => {
  const app = await uiHarness(t);
  const data = privateState();
  app.storage.set(`stackr-collector:v1:${A}`, collectionModel.exportCollection(data));
  await app.open(A);
  const saving = app.ui.persist(data);
  const verify = app.requests.shift();
  const changing = app.ui.refreshSession();
  app.requests.shift().resolve(Response.json({ storageScope: B }));
  await changing;
  verify.resolve(Response.json({ storageScope: B }));
  await assert.rejects(saving, /session changed/);
  assert.equal(app.writes.length, 0);
  assert.equal(app.storage.has(`stackr-collector:v1:${B}`), false);
  // The rejected write asks the UI to check its session again, without writing.
  for (const request of app.requests) request.resolve(Response.json({ storageScope: B }));
});

test('actual UI masks private header fields, revokes A photo, and ignores late A OCR in B', async (t) => {
  const app = await uiHarness(t);
  const data = privateState();
  app.storage.set(`stackr-collector:v1:${A}`, collectionModel.exportCollection(data));
  await app.open(A);
  app.ui.activate(data.binders[0].id);
  assert.equal(app.node('#page-label').textContent, 'A private binder');
  const reading = app.ui.processPhoto(new Blob(['controlled'], { type: 'image/png' }));
  const oldUrl = app.ui.inspect().photoUrl;
  const changing = app.ui.refreshSession();
  assert.equal(app.node('#binder-count').textContent, '—');
  assert.notEqual(app.node('#page-label').textContent, 'A private binder');
  assert.equal(app.node('#main').innerHTML.includes('A private binder'), false);
  app.requests.shift().resolve(Response.json({ storageScope: B }));
  await changing;
  assert.equal(app.ui.inspect().photo, null);
  assert.equal(app.revoked.includes(oldUrl), true);
  assert.equal(app.photos[0].options.signal.aborted, true);
  app.photos[0].resolve({ name: 'A private observation', number: '025/165', setCode: '' });
  await reading;
  assert.equal(app.ui.inspect().scanName, '');
  assert.equal(app.writes.length, 0);
});

test('actual UI rejects a backup read that completes after its owner changes', async (t) => {
  const app = await uiHarness(t);
  await app.open(A);
  let finishRead;
  const reading = app.dispatchChange({ id: 'import-file', value: 'file', dataset: { ownerScope: A }, files: [{
    size: 100, text: () => new Promise((resolve) => { finishRead = resolve; }),
  }] });
  const changing = app.ui.refreshSession();
  app.requests.shift().resolve(Response.json({ storageScope: B }));
  await changing;
  finishRead(collectionModel.exportCollection(privateState()));
  await reading;
  assert.equal(app.ui.inspect().pendingImport, null);
  assert.equal(app.node('#modal-content').innerHTML, '');
  assert.equal(app.writes.length, 0);
});

test('actual UI does not adopt an A file-picker selection while waiting for a B session check', async (t) => {
  const app = await uiHarness(t);
  await app.open(A);
  const changing = app.ui.refreshSession();
  const reading = app.dispatchChange({ id: 'import-file', value: 'file', dataset: { ownerScope: A }, files: [{
    size: 100, text: async () => collectionModel.exportCollection(privateState()),
  }] });
  app.requests.shift().resolve(Response.json({ storageScope: B }));
  await changing;
  await reading;
  assert.equal(app.ui.inspect().pendingImport, null);
  assert.equal(app.node('#modal-content').innerHTML, '');
  assert.equal(app.writes.length, 0);
});

test('actual UI also refuses an A photo-picker result after a waiting B refresh', async (t) => {
  const app = await uiHarness(t);
  await app.open(A);
  const changing = app.ui.refreshSession();
  const reading = app.dispatchChange({ id: 'scan-photo', dataset: { ownerScope: A },
    files: [new Blob(['controlled photo'], { type: 'image/png' })] });
  app.requests.shift().resolve(Response.json({ storageScope: B }));
  await changing;
  await reading;
  assert.equal(app.photos.length, 0);
  assert.equal(app.ui.inspect().photo, null);
});

test('actual UI leaves private names/counts blank on failed authentication without erasing storage', async (t) => {
  const app = await uiHarness(t);
  const data = privateState();
  const original = collectionModel.exportCollection(data);
  app.storage.set(`stackr-collector:v1:${A}`, original);
  await app.open(A);
  app.ui.activate(data.binders[0].id);
  const checking = app.ui.refreshSession();
  app.requests.shift().resolve(Response.json({ error: { message: 'Sign-in required.' } }, { status: 401 }));
  await checking;
  assert.equal(app.ui.inspect().ready, false);
  assert.equal(app.node('#binder-count').textContent, '—');
  assert.equal(app.node('#page-label').textContent.includes('A private'), false);
  assert.equal(app.node('#main').innerHTML.includes('A private'), false);
  assert.equal(app.node('#modal-content').innerHTML, '');
  assert.equal(app.storage.get(`stackr-collector:v1:${A}`), original);
});

test('actual UI permits an explicit verified same-account write under its exact local storage key', async (t) => {
  const app = await uiHarness(t);
  await app.open(A);
  const data = privateState();
  const saving = app.ui.persist(data);
  app.requests.shift().resolve(Response.json({ storageScope: A }));
  await saving;
  assert.equal(app.writes.length, 1);
  assert.equal(app.writes[0].key, `stackr-collector:v1:${A}`);
  assert.equal(collectionModel.importCollection(app.writes[0].value).binders[0].name, 'A private binder');
  assert.equal(app.storage.has(`stackr-collector:v1:${B}`), false);
});

test('actual save/export authentication failures mask private UI and keep stored data intact', async (t) => {
  for (const operation of ['save', 'export']) {
    const app = await uiHarness(t);
    const data = privateState();
    const original = collectionModel.exportCollection(data);
    app.storage.set(`stackr-collector:v1:${A}`, original);
    await app.open(A);
    app.ui.activate(data.binders[0].id);
    const verifying = operation === 'save' ? app.ui.persist(data) : app.ui.exportBackup();
    app.requests.shift().resolve(Response.json({ error: { message: 'Sign-in required.' } }, { status: 401 }));
    await assert.rejects(verifying, /Sign-in required/);
    assert.equal(app.ui.inspect().ready, false, operation);
    assert.equal(app.node('#binder-count').textContent, '—', operation);
    assert.equal(app.node('#page-label').textContent.includes('A private'), false, operation);
    assert.equal(app.node('#main').innerHTML.includes('A private'), false, operation);
    assert.equal(app.storage.get(`stackr-collector:v1:${A}`), original, operation);
    assert.equal(app.writes.length, 0, operation);
  }
});

test('a late authentication failure from A cannot mask a newer verified B session', async (t) => {
  const app = await uiHarness(t);
  await app.open(A);
  const saving = app.ui.persist(privateState());
  const staleVerification = app.requests.shift();
  const changing = app.ui.refreshSession();
  app.requests.shift().resolve(Response.json({ storageScope: B }));
  await changing;
  staleVerification.resolve(Response.json({ error: { message: 'Old sign-in expired.' } }, { status: 401 }));
  await assert.rejects(saving, /Old sign-in expired/);
  assert.equal(app.ui.inspect().scope, B);
  assert.equal(app.ui.inspect().ready, true);
  assert.equal(app.writes.length, 0);
});
