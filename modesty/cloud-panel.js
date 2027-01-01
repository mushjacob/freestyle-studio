/** Freestyle cloud project state and calls for this view. The project follows the host (embedded)
 * or the standalone project picker. */
import {bridgeFetch,hostProjectId} from './freestyle-host-transport.js';
let status = { connected: false };
let projectId = hostProjectId();
let trackId = '';
const pretty = (value) => JSON.stringify(value, null, 2);
function event(name, detail) { window.dispatchEvent(new CustomEvent(name, { detail })); }
async function api(path, body) {
  const response = await bridgeFetch(path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({ error: `HTTP ${response.status}` }));
  if (!response.ok) throw new Error([data.error, data.detail].filter(Boolean).map(v => typeof v === 'string' ? v : pretty(v)).join(' — ') || `HTTP ${response.status}`);
  return data;
}
export async function getCloudStatus() { status = await api('modesty-bridge:/status'); event('vegetable-cloud-status', status); return status; }
export async function cloudCall(name, args = {}) { return api('modesty-bridge:/call', { name, arguments: args }); }
export function getCloudProject() { return { projectId, trackId }; }
/** Tool argument defaults only: the project is the host Studio's open project (never switched from here). */
function setProject(id, track = trackId) {
  if (id !== projectId) track = '';
  projectId = id || ''; trackId = track || '';
}
export function setCloudPanelProject(id) { setProject(id || '', id === projectId ? trackId : ''); }
/** There is no cloud tool panel. Standalone: the project picker. Embedded (or no picker): the host owns the
 * project, so this only announces that the engine is not ready yet (`vegetable-cloud-connect`). */
/** A take ends in the project it was recorded in: the picker stays shut until it is saved. `check` throws while the view itself records. */
let check = () => {};
export function pickerCheck(fn) { check = fn; }
function assertNoTake(host) {
  check();
  let phase = 'idle'; try { phase = host?.recording?.state?.()?.phase ?? 'idle'; } catch { /* no recording here */ }
  if (phase !== 'idle') throw new Error('Stop recording and finish saving the take before changing cloud projects.');
}
/** File ▸ Open…: the host's project picker (Freestyle Home when embedded, the project list standalone). */
export async function openProjectPicker() {
  const host = (globalThis.parent !== globalThis ? globalThis.parent?.__freestyleStudioHost : null) || globalThis.__freestyleStudioHost;
  assertNoTake(host);
  if (typeof host?.showProjectPicker === 'function') return host.showProjectPicker();
  return openCloudPanel();
}

export async function openCloudPanel() {
  const standalone = globalThis.__freestyleStudioHost;
  if (standalone?.mode === 'standalone' && typeof standalone.showProjectPicker === 'function') return standalone.showProjectPicker();
  event('vegetable-cloud-connect', { projectId });
  return null;
}
