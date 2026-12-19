/** DAW mirror v2 binary formats (browser side). Byte for byte the desktop's formats:
 *  FreestyleLiveAudio `LiveAudioPacket` (FA mix / F9 cue / E7 DAW input), `RemoteRecordingCue` (F5), `RemoteRecordingControl` (F7),
 *  `RemoteRecordingAudio` (F8) and DAWBridge `LiveNotePacket` (F4). Big endian. Pure, no I/O. */
export const SOURCE_MIX=0xFA,SOURCE_APP=0xFB,SOURCE_DAW_MIC=0xE7,SOURCE_CUE=0xF9;
export const CUE_MARKER=0xF5,CONTROL_MARKER=0xF7,REC_AUDIO_MARKER=0xF8,NOTES_MARKER=0xF4;
export const KIND_AUDIO=1,KIND_END=2;
/** Opus packets of the mirror: 960 frames at 48 kHz (20 ms). */
export const PACKET_FRAMES=960,PACKET_RATE=48000,PACKET_SECONDS=PACKET_FRAMES/PACKET_RATE;
export const REC_ACTIONS=Object.freeze(['request','approved','ready','started','declined','stopped','heartbeat']);
export const REC_ACTION=Object.freeze(Object.fromEntries(REC_ACTIONS.map((name,index)=>[name,index])));
export const REC_MAX_FRAMES=128;
const MANUAL_DAW_FLAG=0x80000000;
const SOURCES=new Set([SOURCE_MIX,SOURCE_APP,SOURCE_DAW_MIC,SOURCE_CUE]);
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Uint8Array view of an ArrayBuffer / typed array / DataView. */
export function bytesOf(data){
 if(data instanceof Uint8Array)return data;
 if(data instanceof ArrayBuffer)return new Uint8Array(data);
 if(ArrayBuffer.isView(data))return new Uint8Array(data.buffer,data.byteOffset,data.byteLength);
 if(Array.isArray(data))return Uint8Array.from(data);
 return null;
}
export function isUuid(value){return typeof value==='string'&&UUID.test(value);}
/** Swift's UUID string: upper case. */
export function normalizeUuid(value){return isUuid(value)?value.toUpperCase():null;}
export function uuidToBytes(value){
 const id=normalizeUuid(value);if(!id)throw new TypeError('A take id must be a UUID.');
 const hex=id.replaceAll('-',''),out=new Uint8Array(16);
 for(let i=0;i<16;i++)out[i]=parseInt(hex.slice(i*2,i*2+2),16);
 return out;
}
export function bytesToUuid(bytes){
 const hex=[...bytes.subarray(0,16)].map(b=>b.toString(16).padStart(2,'0')).join('').toUpperCase();
 return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}
export function randomUuid(crypto=globalThis.crypto){
 if(typeof crypto?.randomUUID==='function')return crypto.randomUUID().toUpperCase();
 const b=new Uint8Array(16);if(typeof crypto?.getRandomValues==='function')crypto.getRandomValues(b);else for(let i=0;i<16;i++)b[i]=Math.floor(Math.random()*256);
 b[6]=b[6]&0x0f|0x40;b[8]=b[8]&0x3f|0x80;return bytesToUuid(b);
}

/** `LiveAudioPacket(data)`: {source, kind:'audio'|'end', stream, seq, replacesTransport, time, previous, current} or null. */
export function parseLiveAudioPacket(data){
 const b=bytesOf(data);if(!b||b.length<8||!SOURCES.has(b[0]))return null;
 const source=b[0],kind=b[1];if(kind!==KIND_AUDIO&&kind!==KIND_END)return null;
 const stream=b[2]<<8|b[3];let seq=(b[4]<<24|b[5]<<16|b[6]<<8|b[7])>>>0;
 const replacesTransport=source===SOURCE_MIX&&(seq&MANUAL_DAW_FLAG)===0;
 if(source===SOURCE_MIX)seq=(seq&~MANUAL_DAW_FLAG)>>>0;
 const packet={source,kind:kind===KIND_AUDIO?'audio':'end',stream,seq,replacesTransport,time:0,previous:new Uint8Array(0),current:new Uint8Array(0)};
 if(kind===KIND_END)return packet;
 if(b.length<18)return null;
 const view=new DataView(b.buffer,b.byteOffset,b.byteLength),time=view.getFloat64(8,false);
 // NaN or infinity from a peer would poison the jitter buffer (the desktop refuses them the same way). `time` is the
 // session clock in Unix seconds (~1.8e9), so the bound sits far above it.
 if(!Number.isFinite(time)||Math.abs(time)>=1e11)return null;
 const prev=b[16]<<8|b[17];if(b.length<=18+prev)return null;
 packet.time=time;packet.previous=b.slice(18,18+prev);packet.current=b.slice(18+prev);
 return packet;
}
/** `LiveAudioPacket.encoded()` (tests and fakes; the browser never sends audio packets). */
export function encodeLiveAudioPacket({source=SOURCE_MIX,kind='audio',stream=0,seq=0,time=0,previous=new Uint8Array(0),current=new Uint8Array(0),replacesTransport=true}={}){
 const audio=kind==='audio'||kind===KIND_AUDIO,prev=bytesOf(previous)||new Uint8Array(0),cur=bytesOf(current)||new Uint8Array(0);
 const out=new Uint8Array(audio?18+prev.length+cur.length:8),view=new DataView(out.buffer);
 out[0]=source;out[1]=audio?KIND_AUDIO:KIND_END;view.setUint16(2,stream&0xffff,false);
 view.setUint32(4,((seq>>>0)|(source===SOURCE_MIX&&!replacesTransport?MANUAL_DAW_FLAG:0))>>>0,false);
 if(!audio)return out;
 view.setFloat64(8,time,false);view.setUint16(16,prev.length,false);out.set(prev,18);out.set(cur,18+prev.length);
 return out;
}

/** `RemoteRecordingCue(data)`: {take, packet} (the packet's source is F9) or null. */
export function parseRecordingCue(data){
 const b=bytesOf(data);if(!b||b[0]!==CUE_MARKER||b.length<25||b.length>4096)return null;
 const packet=parseLiveAudioPacket(b.subarray(17));if(!packet||packet.source!==SOURCE_CUE)return null;
 return {take:bytesToUuid(b.subarray(1,17)),packet};
}
export function encodeRecordingCue(take,audio){const a=bytesOf(audio),out=new Uint8Array(17+a.length);out[0]=CUE_MARKER;out.set(uuidToBytes(take),1);out.set(a,17);return out;}

/** `RemoteRecordingControl.encoded()`: F7 + JSON {"take":"<UUID>","action":<n>} (Swift JSONEncoder: upper-case UUID). */
export function encodeRecordingControl(take,action){
 const id=normalizeUuid(take),code=typeof action==='string'?REC_ACTION[action]:action;
 if(!id||!Number.isInteger(code)||code<0||code>=REC_ACTIONS.length)throw new TypeError('A recording control needs a take UUID and a known action.');
 const json=new TextEncoder().encode(JSON.stringify({take:id,action:code})),out=new Uint8Array(1+json.length);
 out[0]=CONTROL_MARKER;out.set(json,1);return out;
}
/** `RemoteRecordingControl(data)`: {take, action, name} or null (at most 128 bytes, as the desktop decodes). */
export function parseRecordingControl(data){
 const b=bytesOf(data);if(!b||b[0]!==CONTROL_MARKER||b.length>128)return null;
 let value;try{value=JSON.parse(new TextDecoder().decode(b.subarray(1)));}catch{return null;}
 const take=normalizeUuid(value?.take),action=value?.action;
 if(!take||!Number.isInteger(action)||action<0||action>=REC_ACTIONS.length)return null;
 return {take,action,name:REC_ACTIONS[action]};
}

/** `RemoteRecordingAudio.encoded()`: F8 01 <take 16> <rate u32> <cueSourceTime f64> <float32 × 1...128>. Samples are
 *  clamped to ±4 and non-finite ones zeroed, so the desktop's validation never drops a block for one bad sample. */
export function encodeRecordingAudio({take,sampleRate,cueSourceTime,samples}){
 const n=samples?.length|0;
 if(!(sampleRate>=8000&&sampleRate<=192000)||!Number.isFinite(cueSourceTime)||!(cueSourceTime>0)||n<1||n>REC_MAX_FRAMES)throw new RangeError('A recording block needs 1-128 samples, a sample rate and a positive cue time.');
 const out=new Uint8Array(30+n*4),view=new DataView(out.buffer);
 out[0]=REC_AUDIO_MARKER;out[1]=1;out.set(uuidToBytes(take),2);view.setUint32(18,sampleRate>>>0,false);view.setFloat64(22,cueSourceTime,false);
 for(let i=0;i<n;i++){const s=samples[i];view.setFloat32(30+i*4,Number.isFinite(s)?Math.max(-4,Math.min(4,s)):0,false);}
 return out;
}
export function parseRecordingAudio(data){
 const b=bytesOf(data);if(!b||b[0]!==REC_AUDIO_MARKER||b[1]!==1)return null;
 const length=b.length-30;if(length<4||length>REC_MAX_FRAMES*4||length%4)return null;
 const view=new DataView(b.buffer,b.byteOffset,b.byteLength),samples=new Float32Array(length/4);
 for(let i=0;i<samples.length;i++)samples[i]=view.getFloat32(30+i*4,false);
 return {take:bytesToUuid(b.subarray(2,18)),sampleRate:view.getUint32(18,false),cueSourceTime:view.getFloat64(22,false),samples};
}

/** `LiveNotePacket.encoded()`: F4 + JSON (at most 8192 bytes). */
export function encodeLiveNotes(json){
 const body=new TextEncoder().encode(JSON.stringify(json));if(body.length+1>8192)throw new RangeError('A live-notes packet is limited to 8192 bytes.');
 const out=new Uint8Array(1+body.length);out[0]=NOTES_MARKER;out.set(body,1);return out;
}
export function parseLiveNotes(data){const b=bytesOf(data);if(!b||b[0]!==NOTES_MARKER||b.length>8192)return null;try{return JSON.parse(new TextDecoder().decode(b.subarray(1)));}catch{return null;}}

/** What a binary message on a mirror channel is. */
export function messageKind(data){const b=bytesOf(data);if(!b||!b.length)return null;return {[SOURCE_MIX]:'mix',[SOURCE_CUE]:'cue-packet',[CUE_MARKER]:'cue',[CONTROL_MARKER]:'control',[REC_AUDIO_MARKER]:'rec-audio',[NOTES_MARKER]:'notes'}[b[0]]||null;}
