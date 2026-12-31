/** Files dropped on the Playlist: every drop is imported, one after the other, in the project it was dropped in. All views. */
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
const views=['Vegetable Studio','Trashlab','Disabelton','Illogic Amateur','Illogic Amateur Classic','Street Band'],load=(view,name)=>import(new URL(`../${encodeURIComponent(view)}/${name}`,import.meta.url)),source=view=>readFileSync(new URL(`../${encodeURIComponent(view)}/app.js`,import.meta.url),'utf8');
const cut=(text,start,end)=>{const from=text.indexOf(start);assert.ok(from>=0,start);const to=text.indexOf(end,from);assert.ok(to>0,end);return text.slice(from,to);};
const node=()=>({style:{},dataset:{},append(){},remove(){},setAttribute(){},addEventListener(){},removeEventListener(){},contains:()=>false});
const file=(name,size=1000)=>({name,size}),event=(...files)=>({dataTransfer:{types:['Files'],files,dropEffect:''},preventDefault(){},stopPropagation(){},target:{closest:()=>null}});
async function page(view,options={}){
 const {FileDropController}=await load(view,'file-drop-controller.js'),now={project:'p'},said=[],open=[],imported=[],element={...node(),ownerDocument:{...node(),createElement:node,defaultView:{}}};
 const drops=new FileDropController({element,getScope:()=>({projectId:now.project}),resolveTarget:()=>({zone:'playlist',track:0,beat:0}),onStatus:text=>said.push(text),maxAudioBytes:25*1048576,...options,
  onFiles:async(files,context)=>{context.beginWrite();imported.push(files.map(item=>item.name).join());await new Promise((done,fail)=>open.push({done,fail}));context.assertCurrent();return context.shown;}});
 const turn=async()=>{for(let at=0;at<20;at++)await null;};return{drops,now,said,open,imported,turn};
}
for(const view of views)test(`${view}: files dropped while others are being imported all follow, in order`,async()=>{
 const shown=[],p=await page(view,{onWaiting:files=>{const entry={name:files[0].name,ended:0,done(){entry.ended++;}};shown.push(entry);return entry;}}),{drops,open,imported,turn}=p;
 const all=['a.wav','b.wav','c.wav','d.wav'].map(name=>drops.drop(event(file(name))));await turn();assert.deepEqual(imported,['a.wav']);assert.deepEqual(shown.map(entry=>entry.name),['b.wav','c.wav','d.wav'],'on screen at once');
 for(const count of [2,3,4]){open.at(-1).done();await turn();assert.equal(imported.length,count);assert.equal(drops.busy,true);}
 open.at(-1).done();const results=await Promise.all(all);assert.deepEqual(imported,['a.wav','b.wav','c.wav','d.wav']);assert.deepEqual(results.map(result=>result.status),Array(4).fill('completed'));assert.equal(drops.busy,false);assert.deepEqual(p.said,[]);assert.deepEqual(shown.map(entry=>entry.ended),[1,1,1]);
 const over=event(file('e.wav'));drops.drop(event(file('x.wav')));await turn();drops.over(over);assert.equal(over.dataTransfer.dropEffect,'copy','the browser lets go of a file only over a place that takes it');open.at(-1).done();
});
for(const view of views)test(`${view}: a failed import does not take the next one along, and another project gets none of them`,async()=>{
 const shown=[],p=await page(view,{onWaiting:()=>{const entry={ended:0,done(){entry.ended++;}};shown.push(entry);return entry;}}),{drops,open,imported,turn}=p;
 drops.drop(event(file('a.wav')));drops.drop(event(file('b.wav')));const last=drops.drop(event(file('c.wav'),file('d.wav')));await turn();open[0].fail(new Error('refused'));await turn();assert.deepEqual(imported,['a.wav','b.wav']);assert.deepEqual(p.said,['refused']);
 p.now.project='q';open[1].done();await last;assert.deepEqual(imported,['a.wav','b.wav']);assert.match(p.said.at(-1),/^Not imported: c\.wav, d\.wav\. Another project was opened/);assert.equal(shown[1].ended,1);assert.equal(drops.busy,false);
});
for(const view of views)test(`${view}: a file that is too large is told and the others are imported`,async()=>{
 const p=await page(view);p.drops.drop(event(file('big.wav',26*1048576),file('small.wav')));await p.turn();assert.deepEqual(p.imported,['small.wav']);assert.match(p.said[0],/big\.wav.*at most 25 MB/);p.open[0].done();
 const {readAudioFile}=await load(view,'incoming-audio.js');let running=0,most=0;const read=item=>readAudioFile({arrayBuffer:async()=>new ArrayBuffer(8),...item},{Context:class{async decodeAudioData(){most=Math.max(most,++running);await new Promise(done=>setTimeout(done,2));running--;return{duration:1,sampleRate:8,numberOfChannels:1,getChannelData:()=>new Float32Array(8)};}}});
 const done=await Promise.all([read({size:1}),read({size:26*1048576}),read({size:1}),read({size:1})]);assert.equal(most,1,'one decoded at a time');assert.deepEqual(done.map(audio=>audio?.seconds??null),[1,null,1,1]);
});
for(const view of views)test(`${view}: the clip of a file on its way stays in its own project`,()=>{
 let changed=null;const make=()=>({...node(),isConnected:true,remove(){this.isConnected=false;}}),names={engine:{projectId:'p'},project:{bpm:120},esc:text=>text,document:{createElement:make},$:()=>make(),playlistDropGridFor:()=>({append(el){el.isConnected=true;}}),MutationObserver:class{constructor(run){changed=run;}observe(){}disconnect(){changed=()=>{};}}};
 const show=new Function(...Object.keys(names),cut(source(view),'function showPendingPlaylistClip(','\n/** Keep the provisional clip')+'\nreturn showPendingPlaylistClip;')(...Object.values(names)),clip=show({track:0,beat:0},'{"name":"a"}');
 clip.isConnected=false;changed();assert.equal(clip.isConnected,true,'a drawing of the Playlist keeps it');names.engine.projectId='q';clip.isConnected=false;changed();assert.equal(clip.isConnected,false);assert.equal(clip.dataset.settled,'1');changed();assert.equal(clip.isConnected,false);
});
for(const view of views)test(`${view}: a request never names a track that is not saved`,()=>{
 const text=source(view),{laneToSend,madeLaneIds}=new Function(cut(text,'const madeLaneIds=','\n/** The track a request may name')+'\n'+cut(text,'const laneToSend=','\n')+'\nreturn{laneToSend,madeLaneIds};')();
 assert.equal(laneToSend('local-1'),null);madeLaneIds.set('local-1','lane-9');assert.equal(laneToSend('local-1'),'lane-9');assert.equal(laneToSend('lane-2'),'lane-2');assert.equal(laneToSend(null),null);
 for(const part of ['laneId:laneToSend(target.laneId)||undefined','laneToSend(context.target?.audioLaneId)','target.laneId=laneToSend(target.laneId)','laneId:laneToSend(options.laneId)||undefined'])assert.ok(text.includes(part),part);
});
