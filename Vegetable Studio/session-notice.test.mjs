/** The banner under the toolbar (session-notice.js): what stands between this person and the session's DAW. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {sessionNotices,roomNoticeText,installSessionBanner} from './session-notice.js';
import {installMirrorUi} from './mirror-ui.js';

const streamer={id:'mac-1',name:'Ana',daw:'FL Studio',role:'owner'};
const waiting={state:'busy',reason:'awaiting-approval',streamer,role:'editor',viewer:false};

test('awaiting approval: who is asked, where they answer and what works meanwhile',()=>{
 const [notice,...rest]=sessionNotices({mirror:waiting,room:{active:true,role:'editor'}});
 assert.equal(rest.length,0);assert.equal(notice.tone,'wait');
 assert.equal(notice.title,'Waiting for Ana to allow sharing their FL Studio with you');
 assert.match(notice.text,/Freestyle Lite on their Mac/);assert.match(notice.text,/“Allow” in the bar over their FL Studio, or in the session panel/);
 assert.match(notice.text,/your edits still sync through the session/);assert.match(notice.text,/Play here starts the Freestyle engine, and FL Studio follows it only through the Freestyle server/);
 assert.match(notice.text,/You do not hear their FL Studio yet/);
});
test('declined, view-only and the states that need no banner',()=>{
 const declined=sessionNotices({mirror:{...waiting,reason:'declined'}});
 assert.equal(declined.length,1);assert.match(declined[0].title,/Ana chose not to share/);assert.equal(declined[0].tone,'warn');
 for(const mirror of [{state:'connected',streamer},{state:'connecting',streamer},{state:'none'},{state:'busy',reason:'full',streamer},null])
  assert.deepEqual(sessionNotices({mirror,room:{active:true,role:'editor'}}),[]);
 for(const input of [{room:{active:true,role:'viewer'}},{mirror:{state:'none',viewer:true}}]){
  const [viewer]=sessionNotices(input);
  assert.equal(viewer.title,'You can view this project but not edit it: ask the owner for edit access.');assert.match(viewer.text,/edits and Play are not sent/);
 }
 assert.deepEqual(sessionNotices({mirror:{...waiting,viewer:true},room:{active:true,role:'viewer'}}).map(item=>item.key),['viewer','consent-waiting:mac-1']);
});
test('the live room away: reconnecting with kept edits, offline, waiting for the DAW host, refused',()=>{
 const of=room=>sessionNotices({room:{active:true,role:'editor',...room}})[0];
 assert.match(of({reconnecting:true,queued:2}).text,/2 edits are kept/);assert.match(of({reconnecting:true,queued:1}).text,/1 edit is kept/);
 assert.equal(of({waiting:'lost'}).title,'The live session is offline');
 assert.equal(of({waiting:'unavailable'}).title,'Waiting for the DAW host');assert.match(of({waiting:'unavailable'}).text,/asks again every 15 seconds/);
 assert.match(of({waiting:'refused'}).title,/could not join/);
 assert.deepEqual(sessionNotices({room:{active:false,waiting:'lost'}}),[],'not an FL-shaped project: no room is expected');
});
test('a dropped or refused edit is named',()=>{
 assert.equal(roomNoticeText({kind:'dropped',keys:['ch/3/g/2'],reason:'timeout'}),'Not sent: the live session did not come back in time, so the steps of channel 4 in pattern 2 was not applied in the DAW. Make it again when it is back.');
 assert.match(roomNoticeText({kind:'dropped',keys:['mx/1/vol','mx/2/vol'],reason:'viewer'}),/were not applied, because you can view this project but not edit it/);
 assert.equal(roomNoticeText({kind:'refused',code:'invalid_value',keys:['mx/0/vol'],reverted:true}),'Not applied: the volume of the Master track, because the live session did not accept its value. It was put back here.');
 assert.match(roomNoticeText({kind:'refused',code:'invalid_op',keys:[],reverted:false}),/your last edit.*Edits sent together with it were not applied either/);
 assert.match(roomNoticeText({kind:'refused',code:'editor_required',keys:[]}),/ask the owner for edit access/);
 assert.equal(roomNoticeText({kind:'restored',sent:2}),null);assert.equal(roomNoticeText({kind:'status'}),null);
});

/** Just enough DOM for the banner and the mirror chip. */
function fakeDocument(){
 const element=tag=>{
  const el={tagName:tag,children:[],style:{},dataset:{},attributes:{},classList:{toggle(){},add(){},remove(){},contains:()=>false},parentNode:null,textContent:'',
   setAttribute(name,value){this.attributes[name]=String(value);},
   appendChild(child){child.parentNode=this;this.children.push(child);return child;},
   insertBefore(child){child.parentNode=this;this.children.push(child);return child;},
   removeChild(child){this.children=this.children.filter(item=>item!==child);child.parentNode=null;return child;},
   remove(){this.parentNode?.removeChild(this);},
   get firstChild(){return this.children[0]||null;}};
  return el;
 };
 const doc={createElement:element,body:element('body'),addEventListener(){},removeEventListener(){}};
 return doc;
}
const texts=box=>box.children.map(row=>row.children[0].children.map(part=>part.textContent).join(' | '));

test('the banner stays while the state does, clears by itself, and keeps an alert until it is dismissed',()=>{
 const doc=fakeDocument(),banner=installSessionBanner({document:doc}),box=doc.body.children[0];
 assert.equal(box.style.display,'none');assert.equal(box.attributes.role,'status');
 banner.update(sessionNotices({mirror:waiting}));
 assert.equal(box.style.display,'flex');assert.equal(box.children.length,1);assert.match(texts(box)[0],/^Waiting for Ana to allow/);
 banner.update(sessionNotices({mirror:waiting}));assert.equal(box.children.length,1,'the same state is not drawn twice');
 // Hidden by the person: it stays hidden while the state lasts, and a new state shows again.
 box.children[0].children[1].onclick();assert.equal(box.style.display,'none');
 banner.update(sessionNotices({mirror:waiting}));assert.equal(box.style.display,'none');
 banner.update(sessionNotices({mirror:{...waiting,reason:'declined'}}));assert.match(texts(box)[0],/chose not to share/);
 banner.update(sessionNotices({mirror:{state:'connected',streamer}}));assert.equal(box.style.display,'none','allowed: it clears by itself');
 banner.update(sessionNotices({mirror:waiting}));assert.equal(box.children.length,1,'asked again later: shown again');
 banner.alert('Not applied: the tempo.');banner.alert('Not applied: the tempo.');
 assert.equal(box.children.length,2);assert.match(texts(box)[0],/Not applied \| Not applied: the tempo\./);
 banner.update([]);assert.equal(box.children.length,1,'an alert outlives the state');
 box.children[0].children[1].onclick();assert.equal(box.style.display,'none');
});

test('the mirror UI reports every status it paints, so the banner follows the chip',async()=>{
 const doc=fakeDocument(),anchor=doc.createElement('div');doc.body.appendChild(anchor);
 const seen=[];let status={state:'none'},change=null;
 const ui=installMirrorUi({host:{dawRoom:{available:true,join:async()=>({}),leave(){},onPresence:()=>()=>{},onSignal:()=>()=>{},peers:()=>[]}},document:doc,anchor,getProjectId:()=>'p1',
  onPaint:s=>seen.push(mirrorKey(s)),
  createController:options=>{change=options.onChange;return{start:async()=>{},status:()=>status,setShown(){},stop(){},resume(){},recorder:{state:'idle'}};}});
 function mirrorKey(s){return `${s.state}${s.reason?`:${s.reason}`:''}`;}
 assert.ok(ui);
 status=waiting;change();status={state:'connected',streamer};change();
 assert.deepEqual([...new Set(seen)],['none','busy:awaiting-approval','connected']);
 ui.stop();
});
