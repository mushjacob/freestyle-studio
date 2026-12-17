/** FL's solo and Playlist track names in the live room (fl-room.js): `pt/solo`, `pt/names`, `ch/<c>/solo`,
 *  `mx/<n>/solo`. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {flSoloTracks,flTrackSoloOps,flTrackAudible,flTrackNames,flTrackName,flTrackNameOps,flChannelSolo,flChannelSoloOps,flChannelSoloExclusiveOps,flSoloChannels,
 flInsertSolo,flInsertSoloOps,flInsertSoloExclusiveOps,flSoloInserts,flTrackMuteOps} from './fl-room.js';

test('pt/solo is the whole list of soloed track numbers, numbered as pt/muted',()=>{
 assert.deepEqual([...flSoloTracks({})],[]);
 assert.deepEqual([...flSoloTracks({'pt/solo':[5,2,'3',0,501,2.5]})],[5,2]);
 assert.deepEqual(flTrackSoloOps({},3),[['pt/solo',[3]]]);
 assert.deepEqual(flTrackSoloOps({'pt/solo':[5,2]},3),[['pt/solo',[2,3,5]]]);
 assert.deepEqual(flTrackSoloOps({'pt/solo':[5,2]},5),[['pt/solo',[2]]]);
 assert.deepEqual(flTrackSoloOps({'pt/solo':[5]},5,true),[['pt/solo',[5]]]);
 assert.deepEqual(flTrackSoloOps({'pt/solo':[5]},5,false),[['pt/solo',[]]]);
 // The same key shape and numbering as the mute list.
 assert.deepEqual(flTrackMuteOps({},3),[['pt/muted',[3]]]);
 assert.throws(()=>flTrackSoloOps({},0),/Playlist track/);assert.throws(()=>flTrackSoloOps({},501),/Playlist track/);
});
test('FL solos one Playlist track at a time: exclusive leaves the track alone in the list, again empties it',()=>{
 assert.deepEqual(flTrackSoloOps({'pt/solo':[2,7]},4,undefined,{exclusive:true}),[['pt/solo',[4]]]);
 assert.deepEqual(flTrackSoloOps({'pt/solo':[4]},4,undefined,{exclusive:true}),[['pt/solo',[]]]);
 assert.deepEqual(flTrackSoloOps({'pt/solo':[2,4]},4,undefined,{exclusive:true}),[['pt/solo',[2]]]);
});
test('a track is heard when it is not muted and, while any track is soloed, is one of them',()=>{
 assert.equal(flTrackAudible({},1),true);
 assert.equal(flTrackAudible({'pt/muted':[1]},1),false);
 assert.equal(flTrackAudible({'pt/solo':[2]},1),false);assert.equal(flTrackAudible({'pt/solo':[2]},2),true);
 assert.equal(flTrackAudible({'pt/solo':[2],'pt/muted':[2]},2),false);
});
test('pt/names maps a track number (string) to its name; only renamed tracks are there',()=>{
 const state={'pt/names':{'3':'Drums','12':' Bass ','0':'x','x':'y','4':'','5':7,'501':'far'}};
 assert.deepEqual([...flTrackNames(state)],[[3,'Drums'],[12,'Bass']]);
 assert.equal(flTrackName(state,3),'Drums');assert.equal(flTrackName(state,4),null);assert.equal(flTrackName({},1),null);
 assert.equal(flTrackName({'pt/names':['a']},1),null);
 assert.deepEqual(flTrackNameOps({},2,'Lead'),[['pt/names',{'2':'Lead'}]]);
 // The whole object is written, the other names kept, keys as strings.
 assert.deepEqual(flTrackNameOps({'pt/names':{'12':'Bass','3':'Drums'}},7,' Keys '),[['pt/names',{'3':'Drums','7':'Keys','12':'Bass'}]]);
 assert.deepEqual(Object.keys(flTrackNameOps({'pt/names':{'12':'Bass','3':'Drums'}},7,'Keys')[0][1]),['3','7','12']);
 assert.deepEqual(flTrackNameOps({'pt/names':{'3':'Drums'}},3,'Kit'),[['pt/names',{'3':'Kit'}]]);
});
test('an empty name or FL\'s own "Track N" removes the entry',()=>{
 assert.deepEqual(flTrackNameOps({'pt/names':{'3':'Drums','4':'Bass'}},3,''),[['pt/names',{'4':'Bass'}]]);
 assert.deepEqual(flTrackNameOps({'pt/names':{'3':'Drums'}},3,'Track 3'),[['pt/names',{}]]);
 // Another track's default name is a name like any other.
 assert.deepEqual(flTrackNameOps({},3,'Track 4'),[['pt/names',{'3':'Track 4'}]]);
 assert.throws(()=>flTrackNameOps({},0,'x'),/Playlist track/);assert.throws(()=>flTrackNameOps({},1,'a\nb'),/plain text/);
 assert.equal(flTrackNameOps({},1,'n'.repeat(300))[0][1]['1'].length,128);
});
test('channel solo is ch/<c>/solo = 1|0, beside ch/<c>/mute',()=>{
 assert.deepEqual(flChannelSoloOps(4,true),[['ch/4/solo',1]]);assert.deepEqual(flChannelSoloOps(0,false),[['ch/0/solo',0]]);
 assert.equal(flChannelSolo({'ch/4/solo':1},4),true);assert.equal(flChannelSolo({'ch/4/solo':0},4),false);assert.equal(flChannelSolo({'ch/4/solo':true},4),true);
 assert.equal(flChannelSolo({},4),null);assert.equal(flChannelSolo({'ch/4/mute':1},4),null);
 assert.deepEqual(flSoloChannels({'ch/7/solo':1,'ch/2/solo':1,'ch/3/solo':0,'ch/2/mute':1,'mx/2/solo':1}),[2,7]);
 assert.throws(()=>flChannelSoloOps(-1,true),/channel/);
 // FL solos one channel at a time.
 assert.deepEqual(flChannelSoloExclusiveOps({},3),[['ch/3/solo',1]]);
 assert.deepEqual(flChannelSoloExclusiveOps({'ch/1/solo':1,'ch/5/solo':1},3),[['ch/3/solo',1],['ch/1/solo',0],['ch/5/solo',0]]);
 assert.deepEqual(flChannelSoloExclusiveOps({'ch/3/solo':1},3),[['ch/3/solo',0]]);
 assert.deepEqual(flChannelSoloExclusiveOps({'ch/3/solo':1,'ch/5/solo':1},3),[['ch/5/solo',0]]);
});
test('insert solo is mx/<n>/solo = 1|0 for inserts 1..125, beside mx/<n>/mute',()=>{
 assert.deepEqual(flInsertSoloOps(12,true),[['mx/12/solo',1]]);assert.deepEqual(flInsertSoloOps(12,false),[['mx/12/solo',0]]);
 assert.throws(()=>flInsertSoloOps(0,true),/insert/);assert.throws(()=>flInsertSoloOps(126,true),/insert/);
 assert.equal(flInsertSolo({'mx/12/solo':1},12),true);assert.equal(flInsertSolo({'mx/12/solo':0},12),false);assert.equal(flInsertSolo({},12),null);assert.equal(flInsertSolo({'mx/0/solo':1},0),null);
 assert.deepEqual(flSoloInserts({'mx/9/solo':1,'mx/3/solo':1,'mx/4/solo':0,'mx/0/solo':1,'mx/3/mute':1,'mx/3/1':{n:'Fruity Reeverb 2'}}),[3,9]);
 assert.deepEqual(flInsertSoloExclusiveOps({'mx/3/solo':1,'mx/9/solo':1},5),[['mx/5/solo',1],['mx/3/solo',0],['mx/9/solo',0]]);
 assert.deepEqual(flInsertSoloExclusiveOps({'mx/5/solo':1},5),[['mx/5/solo',0]]);
 assert.deepEqual(flInsertSoloExclusiveOps({'mx/5/solo':1,'mx/9/solo':1},5),[['mx/9/solo',0]]);
});

import {createFlRoom} from './fl-room.js';
function joiningRoom(join){
 const timers=new Map(),host={join,leave(){},state(){return{};},onOps(){},sendOps(){}};
 const room=createFlRoom({getRoom:()=>host,later:(fn,delay)=>{timers.set(delay,fn);return delay;},cancel:id=>timers.delete(id)});
 return {room,timers,host};
}
test('FL retries a transient initial ticket failure without a page reload or duplicate holds',async()=>{
 let calls=0;
 const {room,timers}=joiningRoom(async()=>{if(++calls===1)throw {status:503};return {role:'editor'};});
 await room.start();await room.start();assert.equal(calls,1);
 timers.get(1000)();await Promise.resolve();assert.equal(room.joined,true);assert.equal(calls,2);
});
test('FL stops pending retries and ignores a late welcome from a previous project',async()=>{
 let welcome;
 const {room,timers,host}=joiningRoom(()=>new Promise(resolve=>{welcome=resolve;}));
 host.available=false;await room.start();assert.equal(timers.size,1);
 room.stop();assert.equal(timers.size,0);
 host.available=true;const pending=room.start();room.reset();welcome({role:'editor'});
 assert.equal(await pending,false);assert.equal(room.joined,false);
});
test('FL never automatically retries a denied join',async()=>{
 const {room,timers}=joiningRoom(async()=>{throw {status:403};});
 await room.start();assert.equal(timers.size,0);
});
