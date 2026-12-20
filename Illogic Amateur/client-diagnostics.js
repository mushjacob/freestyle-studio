import {hostFetch,freestyleOrigin} from './freestyle-host-transport.js';
/** Local debug log: browser-reported diagnostics sent to the loopback server's
 * `/api/diagnostics/client` ring so agents can see what the real browser did.
 * Never send credentials, tokens or user content beyond ids/field names/counts.
 *
 * Round 10: the log went silent mid-session. Every POST used `keepalive: true`,
 * whose in-flight body budget is 64 KB per document in Chromium; a send over
 * that budget is rejected, and the old `.catch(() => {})` discarded the whole
 * batch with no trace (a queue over 200 was also trimmed silently). Now:
 * - ordinary flushes use a plain fetch; keepalive is reserved for page hide
 *   and only within the budget,
 * - each POST body is size-bounded,
 * - a failed batch is put back and retried with backoff (bounded),
 * - every entry carries a sequence number and any loss is reported as a
 *   `client-log-dropped` entry, so a gap is visible instead of silent,
 * - the flush timer is always re-armed while entries are waiting. */
const MAX_QUEUE = 400, MAX_BATCH = 50, MAX_BODY = 48 * 1024, KEEPALIVE_BUDGET = 60 * 1024, MAX_ENTRY = 4000;

export function createClientLogger({
  fetch: fetchImpl = (...args) => hostFetch(...args),
  enabled = () => { if (typeof window === 'undefined' || typeof globalThis.fetch !== 'function') return false; try { return /^(127\.0\.0\.1|localhost)$/.test(new URL(freestyleOrigin()).hostname); } catch { return false; } },
  setTimer = (fn, ms) => setTimeout(fn, ms),
  now = () => Date.now(),
  url = '/api/diagnostics/client',
  // One id per page load: `seq` restarts at 1 after a reload, so entries carry
  // their page and the server marks each page's first entry.
  pageId = (() => { try { return globalThis.crypto?.randomUUID?.().slice(0, 13) || `p${Date.now().toString(36)}`; } catch { return `p${Date.now().toString(36)}`; } })(),
} = {}) {
  const queue = [];
  let timer = null, sending = false, seq = 0, dropped = 0, failures = 0, keepaliveInFlight = 0;
  const stats = {sent: 0, failedPosts: 0, dropped: 0, requeued: 0};

  function schedule(ms) {
    if (timer !== null) return;
    try { timer = setTimer(() => { timer = null; flush(); }, ms); } catch { timer = null; }
  }
  function noteDrop(count) { if (count > 0) { dropped += count; stats.dropped += count; } }
  function trim() { if (queue.length > MAX_QUEUE) noteDrop(queue.splice(0, queue.length - MAX_QUEUE).length); }

  function take() {
    // A loss report always travels first so the gap sits next to its cause.
    const reported = dropped, batch = reported ? [{kind: 'client-log-dropped', atMs: now(), seq: ++seq, page: pageId, data: {dropped: reported, reason: 'queue_overflow_or_send_failure'}}] : [];
    dropped = 0;let size = 16 + (reported ? JSON.stringify(batch[0]).length : 0);
    while (queue.length && batch.length < MAX_BATCH) {
      const next = JSON.stringify(queue[0]).length + 1;
      if (batch.length && size + next > MAX_BODY) break;
      batch.push(queue.shift());size += next;
    }
    return {batch, reported, body: JSON.stringify({entries: batch})};
  }

  async function post(body, {keepalive = false} = {}) {
    const response = await fetchImpl(url, {method: 'POST', headers: {'Content-Type': 'application/json'}, body, ...(keepalive ? {keepalive: true} : {})});
    if (!response?.ok) throw new Error(`diagnostics POST ${response?.status}`);
  }

  async function flush() {
    if (sending) return;
    if (!queue.length && !dropped) return;
    let on = false;try { on = enabled(); } catch {}
    if (!on) { queue.length = 0; dropped = 0; return; }
    sending = true;
    const {batch, reported, body} = take();
    try {
      await post(body);
      stats.sent += batch.length;failures = 0;
    } catch {
      stats.failedPosts++;failures++;
      // Put the batch back (oldest first) for a bounded retry instead of losing it.
      const entries = reported ? batch.slice(1) : batch;
      queue.unshift(...entries);stats.requeued += entries.length;dropped += reported;trim();
    } finally {
      sending = false;
      if (queue.length || dropped) schedule(failures ? Math.min(5000, 250 * 2 ** Math.min(failures, 5)) : 50);
    }
  }

  /** Page hide: hand what fits to the browser within the keepalive budget. */
  function flushOnHide() {
    try {
      if (!enabled() || (!queue.length && !dropped)) return;
      const {batch, reported, body} = take();
      if (!batch.length) return;
      if (keepaliveInFlight + body.length > KEEPALIVE_BUDGET) { queue.unshift(...(reported ? batch.slice(1) : batch));dropped += reported;return; }
      keepaliveInFlight += body.length;
      post(body, {keepalive: true}).then(() => { stats.sent += batch.length; }, () => { stats.failedPosts++;dropped += reported;noteDrop(batch.length - (reported ? 1 : 0)); }).finally(() => { keepaliveInFlight -= body.length; });
    } catch {}
  }

  function log(kind, data = {}) {
    try {
      let safe;try { safe = JSON.parse(JSON.stringify(data ?? {})); } catch { safe = {unserializable: true}; }
      const text = JSON.stringify(safe ?? {});
      queue.push({kind: String(kind).slice(0, 80), atMs: now(), seq: ++seq, page: pageId, data: text.length > MAX_ENTRY ? {truncated: text.slice(0, MAX_ENTRY)} : safe});
      trim();
    } catch {}
    schedule(250);
  }

  return {log, flush, flushOnHide, pageId, get pending() { return queue.length; }, get stats() { return {...stats, queued: queue.length, pendingDropped: dropped}; }};
}

const logger = createClientLogger();

/** Sync trace: the same entries, kept in memory (last 600) and, when switched on, printed to the console with
 * timings, so a tester can measure a visible run on production (where the loopback log above is off).
 *
 * Switch on (any one): `localStorage.setItem('freestyle:sync-trace','1')` in the page's origin, or
 * `__freestyleSyncTrace = true` in the view's frame or the top window. No reload is needed; it is read again
 * every second. `__freestyleSyncTraceDump()` returns the kept entries either way.
 *
 * Every line carries `t` (performance.now(), ms) and `inputAgoMs`: the time since this person's last pointer, key
 * or wheel event in the view. On a send line (`room-send`, `fl-room-send`, `mirror-send`, ...) that is input -> send.
 * A `room-recv` line is followed by `room-render` with `ms` from the receipt to the frame after the first DOM change
 * it caused (`dom: false` after 2 s: nothing in the DOM changed, e.g. a canvas-only repaint or a deferred one). */
const TRACE_KEEP = 600, traceRing = [];
let traceFlag = false, traceCheckedAt = -Infinity, lastInputAt = null;
const traceNow = () => { try { return globalThis.performance.now(); } catch { return Date.now(); } };
export function syncTraceEnabled() {
  const now = traceNow();
  if (now - traceCheckedAt < 1000) return traceFlag;
  traceCheckedAt = now;let on = false;
  try { on = globalThis.__freestyleSyncTrace === true; } catch {}
  if (!on) try { on = globalThis.localStorage?.getItem('freestyle:sync-trace') === '1'; } catch {}
  if (!on) try { on = globalThis.top !== globalThis && globalThis.top?.__freestyleSyncTrace === true; } catch {}
  traceFlag = on;return on;
}
function traceKeep(kind, data, t) {
  const entry = {kind, t: Math.round(t * 10) / 10, inputAgoMs: lastInputAt == null ? null : Math.round((t - lastInputAt) * 10) / 10, data};
  traceRing.push(entry);if (traceRing.length > TRACE_KEEP) traceRing.splice(0, traceRing.length - TRACE_KEEP);
  if (syncTraceEnabled()) { let text = '';try { text = JSON.stringify(data ?? {}); } catch { text = '{}'; } try { console.log(`[fs-trace] ${entry.t.toFixed(1)} ${kind} inputAgoMs=${entry.inputAgoMs ?? '-'} ${text.length > 600 ? text.slice(0, 600) + '…' : text}`); } catch {} }
  return entry;
}
/** A trace-only line (never sent to the loopback log). `data` may be a function: it is only called while the trace
 * is on, so a hot path (every room op) costs one flag check when it is off. Returns the kept entry or null. */
export function syncTrace(kind, data = {}, {at = traceNow()} = {}) {
  if (!syncTraceEnabled()) return null;
  let value = data;if (typeof data === 'function') { try { value = data(); } catch { value = {}; } }
  return traceKeep(String(kind).slice(0, 80), value, at);
}
export const syncTraceEntries = () => traceRing.slice();
/** Trace what the live room delivers and how long the page takes to show it. Call with `host.dawRoom` (any number
 * of times; one listener per room object). Attach before the view's own listeners to time from the receipt. */
const tracedRooms = typeof WeakSet === 'function' ? new WeakSet() : null;
export function traceRoomReceive(room, {document: doc = globalThis.document, raf = fn => globalThis.requestAnimationFrame(fn), Observer = globalThis.MutationObserver, setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = id => clearTimeout(id)} = {}) {
  if (!room || typeof room.onOps !== 'function' || !tracedRooms || tracedRooms.has(room)) return false;
  tracedRooms.add(room);let watching = null;
  room.onOps((ops, meta = {}) => {
    if (!syncTraceEnabled()) return;
    const at = traceNow(), keys = (ops || []).map(op => op?.[0]).filter(key => typeof key === 'string');
    // The page's own optimistic write is traced where it is sent.
    if (meta.local === true) return;
    traceKeep('room-recv', {n: keys.length, keys: keys.slice(0, 8), own: meta.own === true, reset: meta.reset === true, from: typeof meta.from === 'string' ? meta.from.slice(0, 12) : null}, at);
    if (meta.own === true || watching || typeof Observer !== 'function' || !doc?.documentElement) return;
    let observer = null, timer = null;
    const done = dom => { if (!watching) return;watching = null;try { observer?.disconnect(); } catch {} clearTimer(timer);const end = () => traceKeep('room-render', {ms: Math.round((traceNow() - at) * 10) / 10, dom, keys: keys.slice(0, 4)}, traceNow());if (dom) { try { raf(end); } catch { end(); } } else end(); };
    watching = at;
    try { observer = new Observer(() => done(true));observer.observe(doc.documentElement, {subtree: true, childList: true, attributes: true, characterData: true}); } catch { watching = null;return; }
    timer = setTimer(() => done(false), 2000);
  });
  return true;
}

/** Record one diagnostic entry. `data` must be small and JSON-safe. */
export function clientLog(kind, data = {}) { try { traceKeep(String(kind).slice(0, 80), data, traceNow()); } catch {} logger.log(kind, data); }
export const clientLogStats = () => logger.stats;

if (typeof window !== 'undefined') {
  window.__freestyleSyncTraceDump = syncTraceEntries;
  try {
    const input = event => { const stamp = Number(event?.timeStamp);lastInputAt = stamp > 0 && stamp <= traceNow() + 1 ? stamp : traceNow(); };
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'keydown', 'wheel', 'input', 'change']) window.addEventListener?.(type, input, {capture: true, passive: true});
  } catch {}
  window.__vegetableClientLog = clientLog;
  window.__vegetableClientLogStats = clientLogStats;
  try { window.addEventListener?.('pagehide', () => logger.flushOnHide()); } catch {}
  try { globalThis.document?.addEventListener?.('visibilitychange', () => { if (globalThis.document.visibilityState === 'hidden') logger.flushOnHide(); }); } catch {}
}
