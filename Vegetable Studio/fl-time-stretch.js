/** FL Studio's time stretching of a Sampler or Audio Clip channel on the project's live room (docs/HOST_CONTRACT.md,
 * "Live DAW room"; the keys beside fl-room.js's and fl-plugin-params.js's).
 *
 * | key | value | written by |
 * | --- | --- | --- |
 * | `ct/<channel>` | `{m, ps, x, t}`, four whole numbers, always together | anyone |
 *
 * | field | range | meaning |
 * | --- | --- | --- |
 * | `m` | -2..9 | FL's Mode menu, FL's own number (`FL_STRETCH_MODES`) |
 * | `ps` | -1200..1200 | PITCH, cents |
 * | `x` | -20000..20000 | MUL, FL's integer: the length ratio is `2 ** (x / 10000)` (0 natural, 10000 twice as long) |
 * | `t` | 0..16777216 | TIME: the stretched length in 1/192 of a beat at the project tempo (768 = 4 beats); 0 = off |
 *
 * `<channel>` is the Channel Rack index from 0. FL stretches the channel, not a placement: every Playlist clip of
 * the channel follows. No key means plain (`ps` 0, `x` 0, `t` 0) with the mode not known. A desktop refuses a value
 * with a field missing, a fraction or a number out of range, so the whole object is always written in one op.
 * After a `ct/` change a desktop writes the channel's new clip lengths into `pl/<track>/<id>` itself: this page
 * writes only `ct/` and draws the lengths the room has.
 *
 * Everything here is pure: no DOM, no clocks. */
import {flRoomAudioClips,flRoomPpq} from './fl-room.js';

/** FL's Mode menu: the number FL stores, the SDK's name and the name FL shows. `live`: FL stretches while it plays,
 * so a drag can be sent as it moves; the others rebuild the sample on every write. */
export const FL_STRETCH_MODES=Object.freeze([
 [-2,'stretch_pro','Stretch pro'],[-1,'stretch','Stretch'],[0,'resample','Resample'],[1,'e3_generic','E3 generic'],[2,'e3_mono','E3 mono'],[3,'slice_stretch','Slice stretch'],
 [4,'slice_map','Slice map'],[5,'auto','Auto'],[6,'e2_generic','E2 generic'],[7,'e2_transient','E2 transient'],[8,'e2_mono','E2 mono'],[9,'e2_speech','E2 speech'],
].map(([code,id,label])=>Object.freeze({code,id,label,live:code<=0})));
/** The mode a change gets when the room has none for the channel: what FL's own panel picks when PITCH is turned on
 * a `resample` channel. */
export const FL_STRETCH_DEFAULT_MODE=5;
export const FL_STRETCH_PITCH_MAX=1200;
export const FL_STRETCH_MUL_MAX=20000;
export const FL_STRETCH_TIME_MAX=16777216;
/** TIME counts 1/192 of a beat, whatever the project's PPQ. */
export const FL_STRETCH_TIME_PER_BEAT=192;
const record=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const int=value=>Number.isSafeInteger(value);
const fail=(message,code='fl_room_invalid')=>Object.assign(new Error(message),{code});
const channelNumber=value=>{if(!int(value)||value<0||value>9999)throw fail('Choose an FL Studio channel.');return value;};
const FIELDS=Object.freeze([['m',-2,9],['ps',-FL_STRETCH_PITCH_MAX,FL_STRETCH_PITCH_MAX],['x',-FL_STRETCH_MUL_MAX,FL_STRETCH_MUL_MAX],['t',0,FL_STRETCH_TIME_MAX]]);

export const flStretchKey=channel=>`ct/${channelNumber(channel)}`;
export function flStretchMode(code){return FL_STRETCH_MODES.find(mode=>mode.code===code)||null;}
/** Whether a mode stretches while FL plays (`m` ≤ 0): only then is a moving control sent before it is let go. */
export function flStretchLive(code){return int(code)&&code<=0;}

/** `ch/<c>/kind` as the room has it, or null. */
export function flStretchChannelKind(state,channel){const kind=state?.[`ch/${channel}/kind`];return typeof kind==='string'&&kind.trim()?kind.trim():null;}
/** Whether FL can stretch the channel: a Sampler or an Audio Clip (`audio`, or `audio_clip` as `cs/<c>` names it). A
 * channel whose kind the room does not say is taken as stretchable when it has a sample (`cs/<c>`) or Playlist audio
 * clips; null when nothing says. */
export function flStretchSupported(state,channel){
 const kind=flStretchChannelKind(state,channel);if(kind)return kind==='sampler'||kind==='audio'||kind==='audio_clip';
 if(record(state?.[`cs/${channel}`]))return true;
 return flRoomAudioClips(state).some(clip=>clip.channel===channel)?true:null;
}

/** The four numbers of a room value, or null when it is not a value a desktop takes: a field missing, a fraction,
 * not a number, or out of range. `300.0` is `300`. */
export function flStretchRead(value){
 if(!record(value))return null;
 const out={};
 for(const [field,min,max]of FIELDS){const n=value[field];if(typeof n!=='number'||!int(n)||n<min||n>max)return null;out[field]=n;}
 return out;
}
/** The channel's stretch as the room has it: `{known, m, ps, x, t}`. `known` false: no (valid) key, so the stretch
 * is plain and `m` is null (the mode is not known). */
export function flStretchValue(state,channel){
 const value=flStretchRead(state?.[flStretchKey(channel)]);
 return value?{known:true,...value}:{known:false,m:null,ps:0,x:0,t:0};
}
export const flStretchPlain=value=>!value||(value.ps===0&&value.x===0&&value.t===0);
export const flStretchSame=(a,b)=>!!a&&!!b&&a.m===b.m&&a.ps===b.ps&&a.x===b.x&&a.t===b.t;

/** The one op that sets a channel's stretch: all four fields as whole numbers. Throws for a value no desktop takes
 * (nothing is rounded into range silently: the controls clamp before they get here). */
export function flStretchOps(channel,value){
 const key=flStretchKey(channel),out={};
 if(!record(value))throw fail('A stretch is a mode, a pitch, a multiplier and a time.');
 for(const [field,min,max]of FIELDS){
  const n=value[field];
  if(typeof n!=='number'||!int(n)||n<min||n>max)throw fail(field==='m'?'Choose one of FL Studio’s stretch modes.':field==='ps'?'Pitch is a whole number of cents from -1200 to 1200.':field==='x'?'The multiplier is out of FL Studio’s range (25% to 400%).':'The time is out of FL Studio’s range.');
  out[field]=n;
 }
 return[[key,out]];
}
/** `value` with `change` laid over it, each field rounded and kept in its range; a mode that is not known becomes
 * `FL_STRETCH_DEFAULT_MODE`. */
export function flStretchWith(value,change={}){
 const next={m:value?.m,ps:value?.ps??0,x:value?.x??0,t:value?.t??0,...change},out={};
 if(!int(next.m)||!flStretchMode(next.m))next.m=FL_STRETCH_DEFAULT_MODE;
 for(const [field,min,max]of FIELDS){const n=Number(next[field]);if(!Number.isFinite(n))throw fail('A stretch value is a number.');out[field]=Math.min(max,Math.max(min,Math.round(n)));}
 return out;
}

// ---------------------------------------------------------------- MUL
/** The length ratio of a MUL value: `2 ** (x / 10000)`. */
export function flStretchRatio(x){return 2**(x/10000);}
/** The MUL value nearest a length ratio (0.25 to 4). */
export function flStretchMulFromRatio(ratio){
 if(!(typeof ratio==='number'&&Number.isFinite(ratio)&&ratio>0))throw fail('A length ratio is a number above 0.');
 return Math.min(FL_STRETCH_MUL_MAX,Math.max(-FL_STRETCH_MUL_MAX,Math.round(Math.log2(ratio)*10000)));
}
const trim=(value,places)=>String(Math.round(value*10**places)/10**places);
/** MUL as text: `"141.4% · ×1.414"`. */
export function flStretchMulText(x){const ratio=flStretchRatio(x);return`${trim(ratio*100,1)}% · ×${trim(ratio,3)}`;}
/** PITCH as text: `"+300 cents"`, `"0 cents"`. */
export function flStretchPitchText(ps){return`${ps>0?'+':''}${ps} cent${Math.abs(ps)===1?'':'s'}`;}

// ---------------------------------------------------------------- TIME
export function flStretchTimeFromBeats(beats){
 if(!(typeof beats==='number'&&Number.isFinite(beats)&&beats>=0))throw fail('A length is a number of beats, 0 or more.');
 return Math.min(FL_STRETCH_TIME_MAX,Math.round(beats*FL_STRETCH_TIME_PER_BEAT));
}
export const flStretchBeats=t=>t/FL_STRETCH_TIME_PER_BEAT;
const plural=(n,word)=>`${trim(n,3)} ${word}${n===1?'':'s'}`;
/** A number of beats as text, with bars when it is a whole number of them: `"8 beats (2 bars)"`. */
export function flStretchBeatsText(beats,beatsPerBar=4){
 const bars=beatsPerBar>0?beats/beatsPerBar:NaN,whole=Number.isFinite(bars)&&bars>=1&&Math.abs(bars-Math.round(bars))<1e-9;
 return whole?`${plural(beats,'beat')} (${plural(Math.round(bars),'bar')})`:plural(beats,'beat');
}
/** TIME as text: `"Off"`, or the beats and how long that is at the project tempo: `"8 beats (2 bars) · 4 s"`. */
export function flStretchTimeText(t,{bpm=null,beatsPerBar=4}={}){
 if(!t)return'Off';
 const beats=flStretchBeats(t),seconds=Number(bpm)>0?beats*60/Number(bpm):null;
 return seconds===null?flStretchBeatsText(beats,beatsPerBar):`${flStretchBeatsText(beats,beatsPerBar)} · ${trim(seconds,2)} s`;
}

/** The channel's audio clips on FL's Playlist as the room has them now: `[{key, track, startBeats, lengthBeats}]`.
 * These are the lengths FL made: nothing is computed from the stretch here. */
export function flStretchClips(state,channel){
 const ppq=flRoomPpq(state);
 return flRoomAudioClips(state).filter(clip=>clip.channel===channel).map(clip=>({key:clip.key,track:clip.track,startBeats:clip.start/ppq,lengthBeats:clip.length/ppq,muted:clip.muted}));
}
/** "Fit to" choices for TIME: `[{t, beats, label, title, nearest}]`. First the whole number of beats and of bars
 * nearest the channel's longest Playlist clip as the room has it (`clipBeats`, when there is one), then fixed
 * lengths. `title` says how long each is at the project tempo. No two choices have the same length. */
export function flStretchFits({beatsPerBar=4,bpm=null,clipBeats=null}={}){
 const perBar=Number(beatsPerBar)>0?Number(beatsPerBar):4,tempo=Number(bpm)>0?Number(bpm):null,out=[],seen=new Set();
 const add=(beats,label,nearest)=>{
  const t=flStretchTimeFromBeats(beats);if(t<=0||seen.has(t))return;seen.add(t);
  out.push({t,beats,label,nearest,title:`Stretch to ${flStretchBeatsText(beats,perBar)}${tempo?` = ${trim(beats*60/tempo,2)} s at ${trim(tempo,3)} BPM`:''}${nearest?' (the nearest to its Playlist clip now)':''}`});
 };
 if(typeof clipBeats==='number'&&Number.isFinite(clipBeats)&&clipBeats>0){
  const beats=Math.max(1,Math.round(clipBeats)),bars=Math.max(1,Math.round(clipBeats/perBar));
  add(beats,`≈ ${plural(beats,'beat')}`,true);add(bars*perBar,`≈ ${plural(bars,'bar')}`,true);
 }
 for(const beats of [1,2])add(beats,plural(beats,'beat'),false);
 for(const bars of [1,2,4,8])add(bars*perBar,plural(bars,'bar'),false);
 return out;
}
