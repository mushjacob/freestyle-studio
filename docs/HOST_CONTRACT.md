# Studio host contract (`window.__freestyleStudioHost`)

The apps are written against one small host object. It is how a UI reaches
Freestyle without knowing whether it runs **inside Freestyle** (the Studio
**View** menu) or **standalone** on your machine.

- **Inside Freestyle:** Freestyle provides the host. Your code must not assume
  anything about how Freestyle implements it.
- **Standalone:** `freestyle-standalone-host.js` (one copy per app; the copies
  share their core but differ in `VIEW_ID` / `APP_NAME` and in the capability
  flags below) implements the same object on the **public
  Studio API v1**, through the local `server.py` bridge. It installs itself only
  when no host exists, so the same app code runs in both places.

App code finds the host as `window.parent.__freestyleStudioHost` (inside
Freestyle) or `globalThis.__freestyleStudioHost` (standalone). See
`freestyle-host-actions.js` / `freestyle-host-transport.js`.

## Members

| Member | Meaning |
|---|---|
| `version` | `1` |
| `mode` | `'standalone'` for the local build; anything else means "inside Freestyle" |
| `capabilities` | Feature flags. Standalone: `directEngine`, `share` and `mozart` are `false`. `patternArm` is `true` in Vegetable Studio, Illogic Amateur and Disabelton (public `previewPattern` `arm_only` + `pattern_preview_start`, since the 2026-11-18 release) and `false` in Modesty, which has no pattern rack. Disabelton also sets `sceneLaunch` (`launchPatternPreviews`) and Illogic Amateur `trickleIce`. Inside Freestyle Studio two more flags are `true`: `hostAudio` (Freestyle plays the engine audio itself, so keep your monitor element muted and use the peer for control, clock and stats only) and `continuousTransport` (switching to another view never stops playback: when you are hidden, pause your own loops but leave the transport rolling, finish only a take you are recording, and follow the engine clock when you are shown again). Both are absent (`false`) in the standalone host. Always check a flag before using the feature. |
| `origin` | Page origin |
| `apiBaseUrl()` | Base for API calls (`/fs/api` standalone) |
| `deviceId()` | Stable per-browser id, sent as `X-Mozart-Device` |
| `getProjectId()` / `getProject()` / `getUser()` | Current project id / summary / user |
| `getActiveView()` | This view's id (`vegetable-studio`, `modesty`) |
| `views()` | Inside Freestyle: `[[id, label], …]`, every Studio view in picker order (incl. `default`). List these in your own View menu. Absent in the standalone host (use the built-in fallback list). |
| `apiFetch(path, init)` | `fetch` to the Freestyle API. `path` is `/api/v1/...`, `/v1/...` or `/api/mcp`. Auth is added for you; your code never sees a token. v1 writes get an `Idempotency-Key`. |
| `dawFetch(route, init, opts)` | Engine routes used by the apps. Standalone maps the ones it supports onto public endpoints (below); anything else answers **501**. `/instruments/installed` answers `{instruments: {<id>: {installed}}}`: offer only what is there with `installed: true`, and everything when a host has no such route (501). |
| `getDawBaseUrl(projectId)` | Engine origin for the project's monitor |
| `getTurnCredentials({forceRefresh})` | TURN credentials for the WebRTC peer |
| `ensureEngineSession()` | Make sure the project's engine session is open |
| `waitForIceGathering(pc, {signal})` | Promise resolved when an offer may be sent: Freestyle Studio's desktop policy (first relay candidate / `complete` / 4 s cap / 2.5 s exit when no candidate at all). Use it instead of waiting for `complete` (~8 s). |
| `openProject(id)` | Switch project; emits `project` |
| `showProjectPicker()` | Standalone project picker |
| `requestView(id)` | Ask Freestyle to switch views (standalone: `false`) |
| `setBottomInset(px)` | Optional. How much of the window's bottom your open panel covers; Freestyle's footer buttons stand above it. `0` puts them back. Call it only while your view is on screen, again after a resize and when your view is shown again: Freestyle goes back to `0` at every view change. |
| `on(event, fn)` | Subscribe; returns an unsubscribe function. Events include `project`. |
| `dawRoom` | The open project's live DAW room as a browser member (below). Lazy: no request and no socket until `join()`. |
| `audio` | Inside Freestyle, when `capabilities.hostAudioMute` is `true`: `setMuted(bool)` (returns the state applied; `true` is ignored while your view is hidden), `isMuted()`, and the `audio:muted` event `{muted, reason}`. It silences the host's engine output while you play the DAW mirror. The host restores it on its own on a view or project change, on `dawRoom.leave()`, or when no DAW member is left. Vegetable Studio mutes it only while FL's stream plays on screen; when hidden (`view` event) it silences the mirror instead. Standalone: absent. |
| `recording` | the Default studio's microphone recorder (see "Recording" below; `capabilities.hostRecording`) |

**Recording: `recording` (2026-12-23).** Every view records the microphone
through the Default studio's recorder: arming, count-in, capture, timing,
upload and recovery are the same code everywhere. The view keeps its own DAW's
workflow (which track is armed, count-in setting, where the take starts).
`host-recording.js` (the same file in every view) adapts it to the view's
engine; without `capabilities.hostRecording` (standalone) the view keeps its
own recorder.

```js
host.recording = {
  available(),            // the studio is open
  beginNotes() / endNotes(), // around a view's own note take: no song loop under it
  start({source, laneId, startSec, countInBeats, micDeviceId}), // source "microphone" (default) | "guitar"
                          // inside the click. All optional: no lane = Default's own choice (it adds a track when
                          // there is none), no startSec = where the song is, countInBeats 0..8. Resolves when the
                          // take records; rejects (code, message) when it does not; AbortError when cancelled.
  stop(),                 // ends the take, or cancels one that is still starting (null). Resolves with
                          // {status: "saved", trackId, laneId, startSec, durationSec} or {status: "pending"}
  state(),                // {phase: "idle"|"arming"|"recording"|"saving", laneId, startSec, countInBeats, countInAtMs}
  level(), inputs(), lastTake(),
}
// events: "recording" (state), "recording-take" (take)
```

How the views use it (`host-recording.js`, `mic-choice.js`, 2026-12-31):

- **Where a take starts.** From a stop: at the view's cursor, always sent as `startSec`, never the position where the
  song was stopped last. Over a rolling song: no `startSec`; the clip is drawn from where the song is when `start`
  resolves.
- **Count-in.** From a stop the song needs time before the take, or it starts before the microphone is open and the
  take is late. The views send one bar (4 beats) by default, the person's own setting if there is one, and 1 beat at
  least when the count-in is off. Over a rolling song: 0.
- **Which microphone.** The first take of a browser tab asks (`inputs()`, virtual devices such as loopback drivers
  last); the answer starts the take and is sent as `micDeviceId` from then on. With one input only nothing is asked.
  It can be changed at any time (right-click on Record; Trashlab's header; Audio Setup in Modesty).

## Live DAW room: `dawRoom`

A view joins the project's `daw-sync` room (where Freestyle for Mac members' DAWs are) as a member with no DAW, to
see who is there and to signal a WebRTC peer to a desktop member (the DAW mirror; media is peer to peer, the server
relays signalling only).

```js
host.dawRoom = {
  available,                      // boolean getter: a project is open, signed in, WebSocket exists
  join(),                         // Promise<{peerId, role, peers, iceServers, iceExpiresAt, code}>
  leave(),                        // closes the socket; presence listeners get []
  onPresence(cb),                 // cb(peers) on every roster change -> unsubscribe
  sendSignal(to, data),           // {"type":"signal","to","data"}; false when not joined
  onSignal(cb),                   // cb(from, data) -> unsubscribe
  iceServers(), peers(), onState(cb), // latest TURN servers (auto-refreshed), roster, {joined, ...}
  selfId(),                       // this page's peer id in the room (string), null before the first join
  state(),                        // the room's keys as a frozen object ({} before join); same object until a change
  onOps(cb),                      // cb(ops, {from, seq, own, reset, local}) on every change -> unsubscribe
  sendOps(ops),                   // [[key, value|null], ...] -> false when not joined, a viewer, or an op is invalid
  onError(cb),                    // optional: cb({code, message, key, keys, id, reverted}) for a refused or lost write -> unsubscribe
  onTransport(cb),                // optional: cb(frame, {replay}) for every relayed transport frame -> unsubscribe
  transport(),                    // optional: the last transport frame known (or null)
  sendTransport(frame),           // optional: this page's Play / Stop / Seek to the room -> false when not sent
  nudgeEngine()                   // optional: this page just sent the engine a transport command itself
}
```

- **Relayed transport (optional, listen only).** The room relays each member's
  `{"type":"transport","from","kind":"play"|"stop"|"seek"|"beacon","play":0|1,"pos":<ticks>,"ppq","loop"?,"t":<sender's session clock, s>}`
  to everyone but its sender (`from` is a DAW member's peer id, or `server:studio` for Freestyle's own engine) and
  remembers the last one for `welcome.transport`. `onTransport(cb)` passes each on as
  `cb({from, kind, play, pos, ppq, loop, t, receivedAt}, {replay})`: `receivedAt` is the page clock (`Date.now()`)
  when it arrived, `replay: true` marks the remembered frame (given at every welcome, and once to a subscriber
  that comes late), which may be old. `transport()` returns the last frame. A view uses it to show Play and Stop
  at once (about 100 ms) instead of waiting for the engine clock: Vegetable Studio lights its Play button from a
  live `play` / `stop` frame (or a beacon that shows a change) until the engine clock reports the same, at most 3 s
  (`room-transport.js`), and only reads the clock again on a `replay`. A view never answers a frame with a
  transport command. A host without `onTransport` leaves the view on the engine clock (the view checks
  `typeof dawRoom.onTransport === 'function'`).
- **The room as the transport (optional).** While a desktop DAW member is in the room (`peers()`: `dawConnected`,
  a desktop DAW, not `unsynced`, not this page) and the DAW mirror is not driving playback, the room is the
  transport: Play / Stop goes to `sendTransport({kind: "play"|"stop"|"seek", play, pos, ppq, mode})` (`mode`
  `"song"` | `"pattern"`, FL's loop mode, sent as `loop` 1 | 0; a pattern plays from its start, the selected one
  is sent as `pat/sel` first) instead of the engine. The DAW and Freestyle's engine both follow the room, so
  nothing starts twice; the room does not relay the frame back, and the view lights its own button at once. A
  pattern is heard through the view's own pattern preview (also when a DAW member plays a pattern: a relayed
  `play` with `loop: 0` starts it, its `stop` ends it). Without such a member, or a host without `sendTransport`,
  the view drives the engine as before; after a transport command it sent the engine itself it calls
  `nudgeEngine()` so the room hears it at once.
- **Refused writes (optional).** The room refuses a whole `ops` frame when one entry is malformed (`invalid_op`,
  `invalid_value`) and any write of a view-only member (`editor_required`). The host puts the refused write back in
  `state()`, reports that through `onOps(ops, {refused: true})` (the old values, `own` false) and calls
  `onError(cb)` listeners with `{code, message, key, id, reverted}`. The view shows it (a notice that names what was
  not applied) and never drops it silently. A host without `onError` but with `meta.refused` is handled too.
  Writes that were sent but lost because the connection dropped before the room had them are reported the same way
  with the code `connection_lost`; one report may stand for several edits, named in `keys`. `reverted` is true only
  when the old values are back in `state()`: the notice then says so.
- **Gaps.** The socket drops now and then. `onState(cb)` must report `{joined: false}` when it does and
  `{joined: true, role}` after the rejoin (before or with the `reset` of `onOps`), and `sendOps` must answer `false`
  while it is not joined. The view keeps the edits made meanwhile (in order, one value a key, at most 512, for up
  to 20 s), sends them after the rejoin and tells the person when it had to drop them (`fl-room.js`, "A gap"); it
  shows "Reconnecting…" meanwhile. When the snapshot also carries `retrying: true` (the host keeps trying) and
  `unavailable: true` (the room is not there now: its session ended when the DAW host left), the view knows it is
  not live. Vegetable Studio shows no notice for a room that is merely away. A host should rejoin at once after an established connection
  drops, keep asking for a room that is not there (slowly), and stop only when this person is refused (401, 403).

- `join()` POSTs `/api/v1/realtime/daw-sync-sessions {project_id, origin}`, opens
  `wss://<Freestyle origin>/api/ws/daw-sync?ticket=<socket_ticket>` (the ticket is single-use, lasts 60 s and is
  bound to the page origin; loopback is allowed) and sends
  `{"type":"join","room":<code>,"peerId":"web-<device>","daw":"Freestyle Studio","dawConnected":false}`. It resolves
  on `welcome`; an `error` before it (e.g. `project_access_denied`, `origin_mismatch`) or a refused POST (`404`,
  `403`) rejects with `error.code`. A `join()` must settle when nothing answers, or the view waits for ever on
  "Connecting…": it rejects, not `fatal`, and the view asks again. The one exception is by design: inside Freestyle
  `join()` waits until a desktop DAW member is live, and the view hears `unavailable` meanwhile. A single attempt there
  ends after at most 8 s for the ticket and 15 s for `welcome`.
- `state()` / `onOps` / `sendOps` are the room's stored picture (`welcome.state`, then every `ops` frame, and `reset`):
  the keys FL Studio members publish (`pn/…`, `ch/…`, `pl/…`, `mx/…`, `fx/…`, `at/…`, `am/…`, `pat/…`, `tempo`, `ppq`).
  `sendOps` sends `{"type":"ops","ops":[…]}`; the server relays it to the other members and keeps it. The Vegetable
  Studio view uses it for what Freestyle has no request for yet (FL insert effects, FL automation clips, a pattern's
  FL name, a clip's left trim and mute, audio clips, Playlist track mutes as the whole `pt/muted` list, Playlist track
  solos as the whole `pt/solo` list (same numbering), Playlist track names as the whole `pt/names` object
  (`{"<track number>": "name"}`, renamed tracks only), channel solo `ch/<c>/solo` and insert solo `mx/<n>/solo`
  (1 or 0, beside FL's `ch/<c>/mute` and `mx/<n>/mute`), an audio
  file dropped on the Playlist as `cs/<next free channel>` plus `pl/<track>/<id>`, and a new channel with one of
  FL's own instruments as `cg/<next free channel>` = `{"g": FL's name for it, "fm": "native"}`, taken back with `null`
  when no desktop has added it in 20 s): see `fl-room.js`, `fl-audio-drop.js` and `fl-generator-add.js`.
  It also writes an FL plug-in's parameters (`fx/<track>/<slot-1>/plugin` then
  `fx/<track>/<slot-1>/p/<i>`, or `gen/<channel>/…`, a bare number 0..1, at most 30 a second per key while a control
  moves) and the mixer track's EQ bands (`mx/<track>/eq/<band 0-2>` = `[gain, frequency, bandwidth]`), asks a desktop
  for a plug-in's parameter list while its panel is open (`px/pw/<ref>`), and reads the list and the display texts a
  desktop answers with (`px/pp/<ref>`, `px/pd/<ref>/<id>`): see `fl-plugin-params.js`. Through `onSignal` it hears a
  member's `{"freestyleLevel": 1, "unapplied": [key, …]}` (or `"over": 1`) and marks a key it wrote as not applied in
  that member's DAW; a host that does not pass those signals to the view leaves only the view's own "no answer" hint.
  It writes FL's time stretching of a Sampler or Audio Clip channel as `ct/<channel>` =
  `{"m": mode -2..9, "ps": cents -1200..1200, "x": multiplier -20000..20000, "t": length in 1/192 beat, 0 = off}`:
  four whole numbers, always all four in one op (the length ratio is `2 ** (x / 10000)`; no key means no stretch and
  an unknown mode), at most 30 a second while a control moves in a realtime mode (`m` ≤ 0) and once on release in the
  others. It never writes a clip length for a stretch: a desktop rewrites `l`, `ss` and `se` of the channel's
  `pl/<track>/<id>` clips after it applied `ct/`, and the view draws those as they arrive. The host relays and keeps
  `ct/<non-negative integer>` like the other keys (an object of four numbers, or `null` from a desktop) and passes
  the `pl/` ops and the `unapplied` signals that follow: see `fl-time-stretch.js`. The audio drop also uses `host.apiFetch` for `POST /api/v1/sync/projects/{id}/media` (with
  `/api/v1/sync/blobs/{sha256}/uploads|commit` for a file the session does not hold yet) and
  `POST /api/v1/media/upload` with `daw_clip_key`. A host whose `dawRoom` lacks these three
  leaves those parts read-only or absent; nothing else depends on them. The standalone dev host and the
  embedded Freestyle host both have them (the view checks `typeof dawRoom.sendOps === 'function'`).
- **What an automation clip moves:** `at/<c>` = `{c: channel, k}` with `k` `channel_volume` / `channel_pan` (the
  channel's volume and pan) or `vol` / `pan` (FL's volume multiplier and pan offset); `{mt: mixer track, k: "vol" |
  "pan"}` for a mixer track. A desktop app lists the newer words it knows in its roster entry, `peers()[].file.knows`.
  Make a clip with `channel_volume` / `channel_pan` only while every connected FL member with the owner or editor role
  lists both (Vegetable Studio: `flChannelWordsKnown`): an older app cannot make such a clip.
  Vegetable Studio does not make them yet (`FL_CHANNEL_AUTOMATION`): the entry stays hidden until the live room keeps
  these words when an older app reports none.
- `peers[]` entries are the room's presence: `id`, `name`, `role` (`owner`/`editor`/`viewer`), `daw`,
  `dawConnected`, and when sent `liveEdits`, `unsynced`, `media`, `file`.
- `iceServers` are the room's TURN credentials, valid in the browser (`new RTCPeerConnection({iceServers})`);
  refreshed before `iceExpiresAt`.
- `data` is relayed untouched; the DAW mirror uses `{"mirror": {...}}` and live notes `{"notes": {...}}`.
  The mirror's `want` carries `caps.audioTrack: true`: a desktop from 0.4.43 then sends FL's mix as a WebRTC Opus
  track on the mirror's own peer connection (played by a `<video playsinline>` element of the view, which a user
  gesture primes) instead of `FA` packets on the data channel; an older desktop keeps sending the packets. The
  streamer may answer `busy` with reason `awaiting-approval` (its user is being asked) or `declined`, and sends
  `{"mirror":{"v":2,"t":"ready","r":<the view's last want session>}}` after Allow; all of it is ordinary `signal`
  data, so the host needs nothing new. Where a host's frame policy blocks media playback in the view, the element
  stays silent until the next click in the view (the view retries on every gesture).
  Cursor dots use `{"cursor": {"v": 1, "c": <position> | null}}` (`fl-cursors.js`): in an FL-shaped project the view
  sends where it points (`{"d":"fl","w":"playlist","x","y","tr","t"}`, `{"w":"piano","x","y","ch","p","k","t"}`,
  `{"w":"rack"|"mixer","x","y"}`) to every other peer of `peers()` with `sendSignal`, at most ten a second, and draws
  the positions it hears through `onSignal`. Desktop members send theirs to `web-…` peers the same way. This needs
  nothing beyond `join`, `leave`, `peers`, `sendSignal` and `onSignal`; the view reads its own id (to skip itself)
  from `selfId()` when the host has it, else from the `peerId` that `join()` answers, and `peers()` entries must carry
  `id` and `name`. The DAW mirror reads `selfId()` the same way, so it never elects this page as the streamer.
- Never send edits through the room: Studio data and edits stay on the Studio API. A viewer's `ops` / `snapshot` /
  `transport` / `status.file` are refused with `editor_required`.
- A dropped socket reconnects with a fresh ticket: at once when an established connection (5 s or older) drops,
  then 1 s doubling to 15 s, and at once when the page is shown again or the network is back. A `404` for the
  ticket (no live session now) is tried again at that pace for as long as the view holds the room; `401` / `403`
  end it. Switching project or unloading the view leaves the room.
- Inside Freestyle there is one membership per tab, shared with the host itself (it joins while a desktop DAW member
  is live): a view's `join()` resolves with that membership and its `leave()` only drops the view's hold, so presence
  may already be flowing before a view calls `join()`.
- Standalone (`daw-room-client.js`): an attempt has 8 s to get the ticket and the socket's address
  (`ticket_timeout`) and 8 s from there to `welcome` (`welcome_timeout`; like a socket that closes before
  `welcome`, tried twice more before the first `join()` of an outage rejects; later ones try once). `leave()` by the last holder and `reset()` reject a `join()`
  under way with `superseded`. The ticket POST goes through the bridge (`/fs/api/v1/...`), the socket opens
  directly from the page to the Freestyle origin that `/api/status` names (`freestyleOrigin`); the bridge never
  relays the socket. The page pings every 5 s and asks for fresh ICE (`{"type":"ice"}`) a minute before it expires.
  A hidden tab's timers are throttled (down to one tick a minute), so the page also pings when it is shown again;
  once the server has answered a ping with `pong`, 12 s without any frame after a ping count as a dead socket,
  which is closed and joined again. A server that pings the page itself (protocol-level ping) is not affected by
  timer throttling.

## Sampler channels: `capabilities.channelSampler`

Vegetable Studio's Channel settings window edits a sample channel. Name, color, volume, on/off, mixer track, sample range,
root note, `samplePlaybackMode`, `sampleReleaseTauSec` and `cutGroup` are channel fields that play today. Everything else is
one `sampler` object on the pattern source, and each of its settings works as soon as the host names it:

```js
capabilities.channelSampler = {
  fields: ['pan', 'pitch', 'loop.start', 'env.volume.attackSec', …], // what the engine plays; the rest is shown greyed out
  options: {'stretch.mode': ['resample']},                           // optional: the menu entries it plays, per setting
  live: true,                                                        // it takes `set_pattern_channel` (below)
  takesBack: true                                                    // ... and `null` in it
}
```

**While a control moves**, with `live: true` and `takesBack: true`, the view sends on the project's control channel at most every 33 ms per control:

```json
{"type":"set_pattern_channel","pattern_id":"…","channel_id":"…","fields":{"sampler.env.volume.attackSec":0.28},"id":"…","key":"…"}
```

`fields` has flat names: `volume`, `muted`, `rootPitch`, `sampleRange`, `samplePlaybackMode`, `sampleReleaseTauSec`,
`cutGroup` and `sampler.<setting>`. The engine applies them at once to that channel, sounding voices included, without
rendering again, and saves nothing. Letting go sends the final value once more and then saves it with the channel PATCH
(one Undo step). After Escape or a refused save the view sends `null` for those fields: every copy of the channel drops the
live value and plays its own saved one again (copies saved before `channelKey` can differ). Without `takesBack` nothing is
sent live, and a change is heard once it is saved.

**In every pattern**: a channel is one instrument, whichever pattern it plays in. When its source has a `channelKey` and the API
has `updateChannelEverywhere`, every channel setting is saved for all patterns with that one request (one Undo step that gives
each pattern its own earlier values back). Otherwise, also when the server answers that it does not know
the route (405, or 404 for a channel that is there), only the open pattern's copy changes. The Channel rack's volume, mute, solo
and Replace are saved the same way. The live message names one copy;
the engine applies it to all copies with the same key. The Channel rack lists a sample channel once per key,
whatever the copies' `rackId`, sound or range; a channel without a key is joined by those, as before.

**Saved**: the PATCH replaces `sampler` as a whole, so the view always sends the complete object. An `env`, `lfo`, `arp` or
`echo` branch is saved with all the settings the host lists; any other missing setting has its default.

| Setting | Values (default) |
|---|---|
| `pan` | −1…1 (0) |
| `pitch` | semitones, −48…48 (0) |
| `startOffset`, `loop.start`, `loop.end` | part of the trimmed sample, 0…1 (0, 0, 1) |
| `loop.enabled`, `loop.pingPong` | true / false (false) |
| `declick` | `out` (default), `transient`, `transient_bleed`, `generic_bleed`, `smooth_bleed`, `crossfade_bleed`, `none` |
| `stretch.mode` | `resample` (default), `stretch`, `stretch_pro`, `e3_generic`, `e3_mono`, `slice_stretch`, `slice_map`, `auto`, `e2_generic`, `e2_transient`, `e2_mono`, `e2_speech` |
| `stretch.pitchCents`, `.multiplier` | −1200…1200 (0), without a change of length, not in `resample`; 0.25…4 (1) times the length |
| `stretch.timeBeats` | 0…192 (0, off): the length of the trimmed sample in beats, following the tempo; `multiplier` comes on top. `resample` reaches the length by speed, so the pitch changes with it |
| `removeDc`, `normalize`, `reverse`, `reversePolarity`, `fadeStereo`, `swapStereo` | true / false (false) |
| `fadeIn`, `fadeOut` | 0…4 (0), depth `d` of a straight fade over the whole sample: gain `max(0, 1 − d × (1 − t))` with `t` 0…1 from the start (in) or from the end (out), so 1 is a fade from silence and 2 is silent for the first half |
| `crossfade` | 0…1 (0): the first `value / 2` of the sample is mixed in a straight line into its last `value / 2`; the beginning stays as it is |
| `trim` | 0…1 (0): the silence before the first and after the last sample above `value / 128` is cut |
| `fx.boost`, `.ringMix`, `.ringFreq`, `.res`, `.reverb` | 0…1 (0); `fx.cut` 0…1 (1). Boost is a gain of `1 + 16 × value`, ring frequency 61…2021 Hz in a straight line |
| `fx.eq`, `.stereoDelay`, `.pogo` | −1…1 (0). Full EQ: `y[n] = x[n] + 0.75 × value × y[n−1]`. Full stereo delay: 46.4 ms, above 0 the left side comes later |
| `fx.clip`, `fx.reverbType` | true / false (false); `a` (default) or `b` |
| `env.<volume\|modX\|modY\|pitch>.enabled` | true / false (false) |
| `env.….delaySec`, `.attackSec`, `.holdSec`, `.decaySec`, `.releaseSec` | seconds, 0…64 (0, 0.463, 0.463, 1.449, 0.463). The decay is the time from full level to silence, so it reaches the sustain level after `decaySec × (1 − sustain)` |
| `env.….sustain` | 0…1 (0.39) |
| `env.….attackTension`, `.decayTension`, `.releaseTension` | −1…1 (0, 0, and for the release −0.79 on `volume`, else 0). Below 0 an attack starts slowly and a decay or release falls fast at first; above 0 the other way round. Curve: `(e^(kp) − 1) / (e^k − 1)` with `k = ∓ln(1 + 0.1 × (6335^abs(tension) − 1))`, for falls read backwards |
| `env.….amount` | −1…1 (0), where 1 is 2400 cents for `pitch`; not for `volume` |
| `lfo.<pan\|volume\|modX\|modY\|pitch>.shape` | `sine` (default), `triangle`, `square` |
| `lfo.….delaySec`, `.attackSec`, `.amount`, `.periodSec` | 0…64 (0, 0.463), −1…1 (0; 1 is 2400 cents for `pitch`), seconds of one cycle 0.01…64 (2.011) |
| `lfo.….global` | true / false (false): one LFO for all notes |
| `env.….tempoSync`, `lfo.….tempoSync` | true / false (false): the times and the speed are meant at 120 BPM and scale with the tempo |
| `filter.type` | `fast_lp` (default), `lp`, `bp`, `hp`, `bs`, `lpx2`, `svf_lp`, `svf_lpx2` |
| `filter.modX`, `filter.modY` | cutoff and resonance, 0…1 (1, 0) |
| `levels.pan`, `.volume`, `.modX`, `.modY` | −1…1 (0), 0…2 (1), −1…1 (0) |
| `poly.max`, `.mono`, `.porta`, `.slideBeats` | 0…64, 0 means no limit (0); false; false; 0…2 (0.038), linear in cents |
| `time.gateBeats`, `.shift`, `.swing`, `.fullPorta` | 0.031…1, 1 means no gate (1); 0…1 of a step (0); 0…1 of the rack's swing (1); true |
| `track.<velocity\|key>.pan`, `.modX`, `.modY`, `.mid` | −1…1 (0); `mid` 0…1 (0.78) for velocity, 0…127 (60) for key |
| `cut`, `cutBy` | 0…64, 0 means none (0). Until both are listed, both show and set `cutGroup` |
| `arp.direction` | `off` (default), `up`, `down`, `up_down`, `up_down_twice`, `random` |
| `arp.timeBeats`, `.gate`, `.range`, `.repeat`, `.slide`, `.chord` | 0.031…1 (0.25), 0…1 (1), 1…8 octaves (1), 1…8 (1), false, `none`, `auto`, `auto_sustain` (default) or a name of the list below |
| `echo.feed` | volume of each echo against the one before, 0…2 (0, off) |
| `echo.pan`, `.modX`, `.modY`, `.pitchCents`, `.timeBeats`, `.count`, `.pingPong`, `.fat` | −2…2 (0), added with every echo; −1…1 (0) twice, −1200…1200 (0), 0…2 (0.75), 1…10 (4), false, false |
| `key.fineCents`, `.mainPitch`, `.addToKey`, `.low`, `.high` | −100…100 (0), true, false, 0…127 (0, 127) |

**What some of them do exactly**

- `fadeStereo`: left × cos(π/2 × t), right × sin(π/2 × t), `t` 0…1 over the sample; the sides are not mixed. `removeDc`: each side
  minus its own mean over the sample. `fx.clip`: a hard limit to −1…1 after the boost.
- `loop` with `crossfade`: `L = crossfade / 2 × loop length`; the last `L` before the loop's end mixes in a straight line into the
  first `L` after its start, and the next round begins at the loop's start + `L`.
- `lfo.….global`: the phase follows the song time, whatever the note's start; delay and attack still count from each note.
- Arpeggiator: the chord's notes from low to high, that list `repeat` times, then the same an octave higher, `range` times. `up`
  plays this list, `down` plays it backwards, `up_down` up and then down with each turning step once, `up_down_twice` with the turning steps
  twice, `random` any step. `none`: every held note runs by itself in octaves. `auto`: the held notes are the chord.
  `auto_sustain`: the same, but a single note with `range` 1 is simply held. Any other name: each held note plays that chord.

`arp.chord` names and their semitones: `major` 0-4-7, `sus2` 0-2-7, `sus4` 0-5-7, `majb5` 0-4-6, `minor` 0-3-7, `mb5` 0-3-6,
`aug` 0-4-8, `augsus4` 0-5-8, `tri` 0-3-6-9, `6` 0-4-7-9, `6sus4` 0-5-7-9, `6add9` 0-4-7-9-14, `m6` 0-3-7-9, `m6add9`
0-3-7-9-14, `7` 0-4-7-10, `7sus4` 0-5-7-10, `7#5` 0-4-8-10, `7b5` 0-4-6-10, `7#9` 0-4-7-10-15, `7b9` 0-4-7-10-13, `7#5#9`
0-4-8-10-15, `7#5b9` 0-4-8-10-13, `7b5b9` 0-4-6-10-13, `7add11` 0-4-7-10-17, `7add13` 0-4-7-10-21, `7#11` 0-4-7-10-18, `maj7`
0-4-7-11, `maj7b5` 0-4-6-11, `maj7#5` 0-4-8-11, `maj7#11` 0-4-7-11-18, `maj7add13` 0-4-7-11-21, `m7` 0-3-7-10, `m7b5`
0-3-6-10, `m7b9` 0-3-7-10-13, `m7add11` 0-3-7-10-17, `m7add13` 0-3-7-10-21, `m-maj7` 0-3-7-11, `m-maj7add11` 0-3-7-11-17,
`m-maj7add13` 0-3-7-11-21, `9` 0-4-7-10-14, `9sus4` 0-5-7-10-14, `add9` 0-4-7-14, `9#5` 0-4-8-10-14, `9b5` 0-4-6-10-14,
`9#11` 0-4-7-10-14-18, `9b13` 0-4-7-10-14-20, `maj9` 0-4-7-11-14, `maj9sus4` 0-5-7-11-14, `maj9#5` 0-4-8-11-14, `maj9#11`
0-4-7-11-14-18, `m9` 0-3-7-10-14, `madd9` 0-3-7-14, `m9b5` 0-3-6-10-14, `m9-maj7` 0-3-7-11-14, `11` 0-4-7-10-14-17, `11b9`
0-4-7-10-13-17, `maj11` 0-4-7-11-14-17, `m11` 0-3-7-10-14-17, `m-maj11` 0-3-7-11-14-17, `13` 0-4-7-10-14-21, `13#9`
0-4-7-10-15-21, `13b9` 0-4-7-10-13-21, `13b5b9` 0-4-6-10-13-21, `maj13` 0-4-7-11-14-21, `m13` 0-3-7-10-14-21, `m-maj13`
0-3-7-11-14-21.

Scales: `scale_major` 0-2-4-5-7-9-11, `scale_major_pentatonic` 0-2-4-7-9, `scale_major_bebop` 0-2-4-5-7-8-9-11,
`scale_minor_harmonic` 0-2-3-5-7-8-11, `scale_minor_melodic` 0-2-3-5-7-9-11, `scale_minor_pentatonic` 0-3-5-7-10,
`scale_minor_natural` 0-2-3-5-7-8-10, `scale_minor_neapolitan` 0-1-3-5-7-8-11, `scale_minor_hungarian` 0-2-3-6-7-8-11,
`scale_whole_tone` 0-2-4-6-8-10, `scale_diminished` 0-2-3-5-6-8-9-11, `scale_dominant_bebop` 0-2-4-5-7-9-10-11,
`scale_in_sen` 0-1-5-7-10, `scale_blues` 0-3-5-6-7-10, `scale_arabic` 0-1-4-5-7-8-11, `scale_enigmatic` 0-1-4-6-8-10-11,
`scale_neapolitan` 0-1-3-5-7-9-11, `scale_dorian` 0-2-3-5-7-9-10, `scale_phrygian` 0-1-3-5-7-8-10, `scale_lydian`
0-2-4-6-7-9-11, `scale_mixolydian` 0-2-4-5-7-9-10, `scale_locrian` 0-1-3-5-6-8-10.

## Standalone mapping onto the public API

| App call | Public Studio API v1 |
|---|---|
| `apiFetch('/api/v1/...')`, `/api/mcp` | Same path on Freestyle via `/fs/api/*` (the bridge adds your OAuth bearer) |
| Live audio peer: `dawFetch('/rick/webrtc/offer')` | `POST /api/v1/projects/{id}/monitor`, then `POST .../monitor/offer` (peer runs as you, `peerGrant: "write"`) |
| Transport / mixer / plug-in fast input | `mozart-control` / `mozart-editor` data channels on that peer |
| Playhead | `engine_clock` pushed on `mozart-control` (~100 ms) |
| Meters, plug-in GUI frames | `mozart-meters`, `mozart-editor-frames` |
| Pattern preview start / stop | `POST .../patterns:preview`, `POST .../pattern-previews:stopAll` |
| TURN refresh | `GET /api/v1/realtime/turn-credentials` |
| Server push (other people's edits) | Interactive-session WebSocket, ticket bound to the page origin |
| Close the peer on exit | `DELETE /api/v1/projects/{id}/monitor?client_id=...` |
| Live DAW room (`dawRoom`) | `POST /api/v1/realtime/daw-sync-sessions {project_id, origin}`, then the page's own `wss://<origin>/api/ws/daw-sync?ticket=...` |

Public references: [Studio API v1](https://freestyle.audio/docs/studio-api.html) ·
[Realtime: sessions & audio](https://freestyle.audio/docs/realtime.html) ·
[Build a DAW UI](https://freestyle.audio/docs/daw-guide.html) ·
[Authentication](https://freestyle.audio/docs/authentication.html) ·
OpenAPI: `https://freestyle.audio/api/v1/openapi.json`.

If a feature needs something this contract or the public API does not offer,
file an **Engine/API request** issue. Do not work around it
with private or undocumented endpoints.

### URLs inside an embedded view

When Freestyle hosts a view in its frame, `location.origin` reads `"null"`
(Chromium and WebKit), and `new URL(x, "null")` throws even for an absolute
`x`. Resolve or validate URLs against the host origin (each view's
`freestyleOrigin()`), never `location.origin`.
