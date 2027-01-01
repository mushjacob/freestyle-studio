import {studioCompatibleRequest} from './studio-api-bridge.js';
import {hostFetch,freestyleHost} from './freestyle-host-transport.js';
/** Freestyle cloud project state and calls for this view. The project follows the host (embedded)
 * or the standalone project picker. */
let status = { connected: false };
const sessionValue = key => { try { return sessionStorage.getItem(key) || ''; } catch { return ''; } };
let projectId = sessionValue('disabelton:cloud-project');
let trackId = sessionValue('disabelton:cloud-track');
/** Inside Freestyle the project is the one open in Studio; this view never picks another. */
const hostProjectId = () => { try { return String(freestyleHost()?.getProjectId?.() || ''); } catch { return ''; } };
const embeddedHost = () => !!freestyleHost();
const pretty = (value) => JSON.stringify(value, null, 2);
function event(name, detail) { window.dispatchEvent(new CustomEvent(name, { detail })); }
async function api(path, body) {
  const response = await hostFetch(path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({ error: `HTTP ${response.status}` }));
  if (!response.ok) throw new Error([data.error, data.detail].filter(Boolean).map(v => typeof v === 'string' ? v : pretty(v)).join(' — ') || `HTTP ${response.status}`);
  return data;
}
export async function getCloudStatus() { status = await api('/api/status'); event('vegetable-cloud-status', status); return status; }
export async function cloudCall(name, args = {}) { const {response,data,request}=await studioCompatibleRequest(name,args);if(!response.ok){const detail=typeof data.error==='object'?data.error:data;throw Object.assign(new Error(detail.message||data.detail||data.error||`HTTP ${response.status}`),detail,{status:response.status,result:data,studioRequest:request,explicitRejection:response.status<500&&detail.stage!=='engine_dispatch',operationUncertain:response.status>=500||detail.stage==='engine_dispatch'});}return data; }
export function getCloudProject() { return { projectId, trackId }; }
// Embedded: mirror the host's project here without dispatching a load
// (freestyle-embed.js loads it); this view never navigates on its own.
try { freestyleHost()?.on?.('project', next => { const id = String(next?.id || ''); if (id === projectId) return; projectId = id; trackId = ''; try { sessionStorage.setItem('disabelton:cloud-project', projectId); sessionStorage.setItem('disabelton:cloud-track', ''); } catch {} }); } catch {}
window.addEventListener('vegetable-cloud-published', e => {
  if (e.detail?.projectId) setProject(e.detail.projectId,e.detail.trackId || '');
});
function setProject(id, track = trackId) {
  // Embedded: a tool result naming another project never switches this view; the host decides.
  if (embeddedHost() && hostProjectId() && (id || '') !== hostProjectId()) { return; }
  projectId = id || ''; trackId = track || '';
  try { sessionStorage.setItem('disabelton:cloud-project', projectId); sessionStorage.setItem('disabelton:cloud-track', trackId); } catch {}
  event('vegetable-cloud-project', { projectId, trackId });
}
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
