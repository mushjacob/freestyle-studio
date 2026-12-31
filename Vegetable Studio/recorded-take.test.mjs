import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {RecordedTakes,addTakeWhenPossible,afterRefusal,channelInPattern,channelOfTake,hasTake,missingNotes,noteKeys,starterOnItsWay,takeIn} from './recorded-take.js';

const tick=()=>new Promise(resolve=>setTimeout(resolve,0)),DAY=86_400_000;
/** One browser: storage and locks shared by its pages. `close(page)` ends the locks a page holds, as the browser does. */
function browser(){
 const data=new Map(),held=new Map();let time=1_800_000_000_000;
 const storage={get length(){return data.size;},key:i=>[...data.keys()][i]??null,getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key)};
 const page=(more={})=>{const mine=new Set(),locks={request:(name,options,run)=>{assert.equal(options.ifAvailable,true);if(held.has(name))return Promise.resolve(run(null));held.set(name,true);mine.add(name);return Promise.resolve(run({name})).finally(()=>{if(mine.delete(name))held.delete(name);});}},takes=new RecordedTakes({storage:()=>storage,locks:()=>locks,now:()=>time,...more});takes.close=()=>{for(const name of mine)held.delete(name);mine.clear();};return takes;};
 return{data,held,page,wait:ms=>{time+=ms;},now:()=>time};
}
const take=(b,more={})=>({id:'t1',at:b.now(),person:'ann',projectId:'p',sent:false,taken:{patternId:'a',channelId:'c',patternName:'Pattern 1',notes:[{id:'n1',pitch:60,start:0},{id:'n2',pitch:62,start:1}]},...more});
const resume=async(page,scope={})=>{const got={add:[],old:[]};got.busy=await page.resume({projectId:'p',person:'ann',...scope},{add:item=>got.add.push(item),old:item=>got.old.push(item)});return got;};

test('recorded notes wait until an edit is possible and are added once; nothing drops them without a word',()=>{
 const run=({busy=0,refuse=0,leaveAt=Infinity,closeAt=Infinity}={})=>{
  const queue=[],seen={added:0,asked:0,gone:[],waiting:0,looks:0};addTakeWhenPossible(()=>{seen.asked++;if(refuse-->0)return false;seen.added++;return true;},{blocked:()=>busy-->0,sameProject:()=>seen.looks++<leaveAt,held:()=>seen.looks<closeAt,gone:why=>seen.gone.push(why),waiting:()=>seen.waiting++,later:fn=>queue.push(fn)});
  for(let i=0;i<500&&queue.length;i++)queue.shift()();assert.equal(queue.length,0);return seen;};
 const now=run();assert.equal(now.added,1);assert.equal(now.waiting,0,'at once when nothing is in the way');
 const held=run({busy:80});assert.equal(held.added,1);assert.equal(held.asked,1,'no refused edit, so no message while a knob is held');assert.equal(held.waiting,1);
 assert.equal(run({refuse:3}).added,1);assert.deepEqual(run({busy:80,leaveAt:20}).gone,['left']);assert.deepEqual(run({refuse:1000}).gone,['refused']);
 const closed=run({busy:20,closeAt:10});assert.equal(closed.added,0,'the page is closing: the next one adds them');assert.deepEqual(closed.gone,[]);
});

test('a take is stored until its save is confirmed, and only one page at a time works on it',async()=>{
 const b=browser(),one=b.page(),item=one.begin(take(b));await tick();assert.equal(b.data.size,1,'stored at once: a crash does not lose it');
 const two=b.page();let got=await resume(two);assert.deepEqual([got.add.length,got.busy],[0,1],'another tab leaves it alone');
 one.sent(item);one.leave();assert.equal(one.has('t1'),false);one.close();
 // Two tabs open the project at the same moment.
 const three=b.page(),both=await Promise.all([resume(two),resume(three)]);assert.equal(both[0].add.length+both[1].add.length,1);
 const [winner,found]=both[0].add.length?[two,both[0].add[0]]:[three,both[1].add[0]];assert.equal(found.sent,true);assert.deepEqual(found.taken,item.taken,'the notes keep their ids');assert.equal(b.data.size,1,'still stored while its save runs');
 winner.end(found);await tick();assert.equal(b.data.size,0);assert.equal(b.held.size,0);got=await resume(b.page());assert.deepEqual([got.add.length,got.busy],[0,0]);
});
test('a take finished by another page while this one asked for it is not added again',async()=>{
 const b=browser(),one=b.page();one.write(take(b));const two=b.page(),claim=two.claim.bind(two);two.claim=async id=>{const release=await claim(id);one.forget(id);return release;};
 assert.deepEqual((await resume(two)).add,[]);await tick();assert.equal(b.held.size,0);
});
test('only the person who played it gets it, only in its project, and not weeks later',async()=>{
 const b=browser(),one=b.page();one.begin(take(b));await tick();one.leave();one.close();const page=b.page();
 for(const scope of[{person:'bob'},{person:null},{projectId:'q'}]){assert.deepEqual((await resume(page,scope)).add,[]);assert.equal(b.data.size,1,JSON.stringify(scope));}
 b.wait(8*DAY);const late=await resume(page);assert.equal(late.add.length,0);assert.equal(late.old.length,1,'its person is told');assert.equal(b.data.size,0);
 page.write(take(b));page.clean();assert.equal(b.data.size,1);b.wait(31*DAY);b.page().clean();assert.equal(b.data.size,0,'nothing stays for good, whoever starts the page');
 const unknown=b.page();unknown.begin(take(b,{person:null}));await tick();unknown.leave();assert.equal(b.data.size,0,'nobody known: nothing stored');
});
test('its project left: another page may go on; no storage or no locks in this browser: the page still works',async()=>{
 const b=browser(),one=b.page(),item=one.begin(take(b));await tick();assert.equal(one.end(item,{keep:true}),true);await tick();assert.equal(b.held.size,0);assert.equal((await resume(one)).add.length,1,'also the same page, when the project is opened again');
 const bare=b.page({storage:()=>{throw new Error('blocked');},locks:()=>undefined}),own=bare.begin(take(b));await tick();assert.equal(bare.has('t1'),true);assert.deepEqual((await resume(bare)).add,[]);assert.equal(bare.end(own,{keep:true}),false,'the message must not promise what is not stored');assert.equal(bare.has('t1'),false);
 const quick=b.page(),short=quick.begin(take(b,{id:'t2'}));quick.end(short);await tick();assert.equal(b.data.has('vegetable:take:t2'),false,'ended before its lock was there');assert.equal(b.held.has('vegetable:take:t2'),false);
});
test('a repeat adds only what is not there yet; the same riff played again is never taken for it',()=>{
 const notes=[{id:'n1',pitch:60,start:0},{id:'n2',pitch:62,start:1.0004}],riff=[{id:'o1',pitch:60,start:.001},{id:'o2',pitch:62,start:1}],ids=(...args)=>missingNotes(...args).map(note=>note.id);
 assert.deepEqual(ids(notes,[]),['n1','n2']);assert.deepEqual(ids(notes,riff),['n1','n2'],'an earlier take of the same notes');assert.deepEqual(ids(notes,[...riff,{id:'n1',pitch:65,start:3}]),['n2'],'moved meanwhile: still that note');
 // FL Studio in the project: saved notes get other ids.
 const had=noteKeys(riff),fl=[{id:'fl:3:s-n1',pitch:60,start:0},{id:'fl:3:77',pitch:62,start:1}];
 assert.deepEqual(ids(notes,[...riff,...fl],had),[]);assert.deepEqual(ids(notes,riff,had),['n1','n2']);assert.deepEqual(ids(notes,[...riff,{id:'fl:3:77',pitch:62,start:1}],had),['n1']);
 assert.deepEqual(ids([{id:'a',pitch:60,start:0},{id:'b',pitch:60,start:.002}],[{id:'fl:3:5',pitch:60,start:0}],[]),['b'],'one saved note stands for one note');assert.equal(missingNotes([{pitch:60,start:0}],[{pitch:61,start:0}]).length,1,'no id is not the same id');
});
test('a take follows its pattern by id only; a new pattern gets its saved id',async()=>{
 const own=id=>`pattern-source:${encodeURIComponent(JSON.stringify([id,'lane 1']))}`;
 assert.equal(channelInPattern(own('new'),'new','saved'),own('saved'));assert.equal(channelInPattern(`${own('new')}:2`,'new','saved'),`${own('saved')}:2`);assert.equal(channelInPattern(own('other'),'new','saved'),own('other'));assert.equal(channelInPattern('lane-1','new','saved'),'lane-1');
 const {allocatePatternSourceChannelId}=await import('./cloud-session.js');assert.equal(channelInPattern(allocatePatternSourceChannelId('new','lane',[],{scoped:true}),'new','saved'),allocatePatternSourceChannelId('saved','lane',[],{scoped:true}),'the ids this view really uses');
 const app=await readFile(new URL('./app.js',import.meta.url),'utf8'),part=app.slice(app.indexOf('let noteTakeRefusal=null'),app.indexOf('function noteRecordTap('));
 assert.doesNotMatch(part,/\.name===/);assert.match(part,/role==='viewer'\)return/);
});
test('only a confirmed save or a final refusal ends a take: no answer, a server fault or 429 keeps it',()=>{
 for(const status of[0,401,408,409,425,429,500,502,503,504])assert.equal(afterRefusal({status,uncertain:false,sentSeq:5},5),'later',String(status));
 for(const status of[400,403,404,410,413,422])assert.equal(afterRefusal({status,uncertain:false,sentSeq:5},5),'final',String(status));
 assert.equal(afterRefusal({status:412,uncertain:false,sentSeq:5},5),'again');assert.equal(afterRefusal({status:412,uncertain:true,sentSeq:5},5),'later');assert.equal(afterRefusal(null,5),'later');
 assert.equal(afterRefusal({status:403,uncertain:false,sentSeq:4},5),'again','not sent, behind the refused save of another edit');
});
test('a take in a new pattern whose page was closed before the answer: found by its saved id or by its notes',async()=>{
 const b=browser(),one=b.page(),item=one.begin(take(b,{taken:{patternId:'local',channelId:'c',patternName:'Pattern 2',notes:[{id:'n1',pitch:60,start:0}]}}));await tick();one.patternsSaved({other:'x'});one.patternsSaved({local:'saved'});assert.equal(item.taken.patternId,'local','this page still shows it under its own id');one.leave();one.close();
 assert.equal((await resume(b.page())).add[0].savedPatternId,'saved');
 const notes=[{id:'n1',pitch:60,start:0},{id:'n2',pitch:62,start:1}];assert.equal(hasTake(notes,{notes:{c:[{id:'n2'}],d:[{id:'n1'}]}}),true);assert.equal(hasTake(notes,{notes:{c:[{id:'n1'}]}}),false);assert.equal(hasTake([{pitch:60,start:0}],{notes:{c:[{pitch:60,start:0}]}}),false,'by id only');
});
test('FL Studio linked, two channels with the same keys and places, the first save gets a 503: the take is not taken for saved',()=>{
 const hat=[{id:'h1',pitch:72,start:0},{id:'h2',pitch:72,start:1}],kick=[{id:'k0',pitch:72,start:3}],taken={patternId:'a',channelId:'kick',notes:[{id:'n1',pitch:72,start:0},{id:'n2',pitch:72,start:1}]},had=noteKeys(kick),pattern=notes=>({id:'a',notes});
 assert.equal(takeIn(pattern({hat,kick}),taken,had),false,'only the hi-hat has them');assert.equal(takeIn(pattern({hat}),taken,had),false);
 // Saved after all: under their ids, or in the kick under the ids FL gives.
 assert.equal(takeIn(pattern({hat,kick:[...kick,...taken.notes]}),taken,had),true);assert.equal(takeIn(pattern({hat,other:taken.notes}),taken,had),true,'an id is unique, whatever the channel is called now');
 const fl=[{id:'fl:3:8',pitch:72,start:0},{id:'fl:3:9',pitch:72,start:1}];assert.equal(takeIn(pattern({hat,kick:[...kick,...fl]}),taken,had),true);assert.equal(takeIn(pattern({hat,kick:[...kick,fl[0]]}),taken,had),false,'one is missing');
 assert.equal(takeIn(pattern({hat,kick:[...kick,...fl]}),taken),false,'without FL Studio by id only');
 // A new pattern got its saved id: its channel has it in its own.
 const own=id=>`pattern-source:${encodeURIComponent(JSON.stringify([id,'kick']))}`;assert.equal(takeIn({id:'saved',notes:{hat,[own('saved')]:fl}},{...taken,patternId:'new',channelId:own('new')},[]),true);
});
test('the instrument is listed under another id after the project was read again: the one of the same name, never a guess',()=>{
 const taken={channelId:'plugin:labs',channelName:'LABS'},row=(id,name,extra={})=>({id,name,type:'instrument',...extra}),lane=row('lane-1','LABS',{laneId:'lane-1'});
 assert.equal(channelOfTake(taken,[row('plugin:labs','LABS'),lane]),'plugin:labs','still there');assert.equal(channelOfTake(taken,[row('kick','Kick'),lane]),'lane-1');assert.equal(channelOfTake(taken,[row('new','LABS')]),'new');
 assert.equal(channelOfTake(taken,[lane,row('lane-2','LABS',{laneId:'lane-2'})]),null,'two of them');assert.equal(channelOfTake(taken,[{id:'x',name:'LABS',type:'sample'}]),null);assert.equal(channelOfTake({channelId:'gone'},[lane]),null);
});
test('Record in the first seconds of a new project waits for its first track and clip, in any other project never',()=>{
 const now=Date.parse('2026-12-31T12:00:00Z'),raw=(extra={})=>({createdAt:'2026-12-31T11:59:55Z',lanes:[],placements:[],clips:[],patterns:[{pattern:{sources:[{kind:'plugin',id:'plugin:labs'},{kind:'sample'}]}}],...extra}),waits=(project,openMs=3000)=>starterOnItsWay(project,openMs,now);
 assert.equal(waits(raw()),true);assert.equal(waits(raw({lanes:[{}]})),true,'the track is there, its clip is not');assert.equal(waits(raw({placements:[{}]})),false);
 assert.equal(waits(raw({createdAt:'2026-12-01T12:00:00Z'})),false);assert.equal(waits(raw({createdAt:undefined})),false);assert.equal(waits(raw(),25000),false);assert.equal(waits(raw({patterns:[{pattern:{sources:[]}}]})),false);assert.equal(waits(null),false);
});
