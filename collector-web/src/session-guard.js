/**
 * A browser collection is scoped to a verified Site session, never a StackR
 * account. Session reads belong to the caller; this guard has no storage/network
 * side effects and cannot change scope while a write is being verified.
 */
export function createSessionGuard() {
  let epoch = 0;
  let scope = null;
  let ready = false;
  let pendingCheck = null;
  const tickets = new WeakSet();
  const validScope = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
  const keyFor = (value) => `stackr-collector:v1:${value}`;

  function invalidate() {
    epoch += 1;
    ready = false;
    scope = null;
    pendingCheck = null;
    return epoch;
  }
  function beginCheck() { pendingCheck = invalidate(); return pendingCheck; }
  function acceptCheck(token, nextScope) {
    if (token !== epoch || token !== pendingCheck) return false;
    if (!validScope(nextScope)) { invalidate(); return false; }
    pendingCheck = null;
    scope = nextScope;
    ready = true;
    return true;
  }
  function failCheck(token) {
    if (token !== epoch || token !== pendingCheck) return false;
    invalidate();
    return true;
  }
  function capture() {
    if (!ready || !scope) throw new Error('The private collection session is not ready.');
    const ticket = Object.freeze({ scope, key: keyFor(scope), epoch });
    tickets.add(ticket);
    return ticket;
  }
  function isCurrent(ticket) {
    return Boolean(ready && ticket && typeof ticket === 'object' && tickets.has(ticket)
      && ticket.epoch === epoch && ticket.scope === scope && ticket.key === keyFor(scope));
  }
  function assertCurrent(ticket) {
    if (!isCurrent(ticket)) throw new Error('The signed-in account changed or is being checked. Reopen this action before continuing.');
    return ticket;
  }
  function canCommit(ticket, verifiedStorageScope) {
    return isCurrent(ticket) && validScope(verifiedStorageScope) && verifiedStorageScope === ticket.scope;
  }
  function snapshot() { return Object.freeze({ epoch, scope, ready }); }

  return Object.freeze({ beginCheck, acceptCheck, failCheck, invalidate, capture, isCurrent, assertCurrent, canCommit, snapshot });
}
