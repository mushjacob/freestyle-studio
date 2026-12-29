/** The Channel settings pages: every setting has its place, and the preview keyboard finds the key under the pointer. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {ENGINE_CONTROLS} from './channel-settings.js';
import {KEYS,isBlackKey,keyAt,keyLeft,keyboardSvg,keyboardWidth,windowHtml} from './channel-settings-pages.js';

test('every setting is on a page; the key zone is set on the keyboard',()=>{
 const placed=new Set([...windowHtml().matchAll(/data-(?:knob|led|select|number|choice)="([^"]+)"/g)].flatMap(([,name])=>(name.startsWith('track.')?['velocity','key']:['pan','volume','modX','modY','pitch']).map(at=>name.replace('@',at))));
 assert.deepEqual(Object.keys(ENGINE_CONTROLS).filter(name=>!placed.has(name)),['key.low','key.high']);
});
test('the key under a point is the key drawn there, at both sizes',()=>{
 for(const white of [KEYS.small,KEYS.large])for(let pitch=0;pitch<128;pitch++){const x=keyLeft(pitch,white)+white*.3;assert.equal(keyAt(x,isBlackKey(pitch)?KEYS.ruler+5:KEYS.height-2,white),pitch);}
 assert.equal(keyAt(-5,70,13),0);assert.equal(keyAt(1e6,70,13),127);assert.equal(keyboardWidth(13),975);assert.equal((keyboardSvg(13,String).match(/data-pitch/g)||[]).length,128);
});
