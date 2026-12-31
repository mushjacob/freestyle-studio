import test from 'node:test';
import assert from 'node:assert/strict';
import {nextTakeName,TakeTrack,TakeFollow} from './take-track.js';

/** Just enough of a header row for the class under test. */
function rows(count,used){
 const document={createElement:()=>{const holder={};Object.defineProperty(holder,'innerHTML',{set(html){holder.firstElementChild={className:'track-label logic-track-header',innerHTML:html};}});return holder;}};
 const list=value=>{let words=new Set(value.split(' '));return{get value(){return[...words].join(' ');},set value(text){words=new Set(text.split(' ').filter(Boolean));},contains:word=>words.has(word),add:word=>words.add(word),remove:word=>words.delete(word)};};
 return Array.from({length:count},(_,track)=>{
  const lane={classList:list(track<used?'track-lane':'track-lane logic-empty-row')},classes=list(track<used?'track-label logic-track-header':'track-label logic-track-header logic-track-empty');
  return{ownerDocument:document,isConnected:true,dataset:{track:String(track),trackKind:track<used?'audio':'empty'},innerHTML:'',classList:classes,get className(){return classes.value;},set className(text){classes.value=text;},closest:()=>lane,setAttribute(){},removeAttribute(){}};
 });
}
const setup=(ids,count=12)=>{const state={ids,labels:rows(count,ids.length)};return{state,take:new TakeTrack({labels:()=>state.labels,laneIds:()=>state.ids,names:()=>['LABS','Vocal 2'],headerHtml:({name})=>name})};};

test('a take is named after the last vocal track',()=>{assert.equal(nextTakeName([]),'Vocal 1');assert.equal(nextTakeName(['LABS','Vocal 1','Vocal 3','My Vocal 9',undefined]),'Vocal 4');});
test('the take gets the first free row at once and keeps it when the rows are drawn again',()=>{
 const {state,take}=setup(['a','b']);assert.equal(take.row(),null);assert.equal(take.begin(),2);assert.equal(state.labels[2].innerHTML,'Vocal 3');assert.equal(state.labels[2].classList.contains('logic-track-empty'),false);assert.equal(state.labels[2].closest().classList.contains('logic-empty-row'),false);
 state.labels=rows(12,2);assert.equal(take.row(),2);assert.equal(state.labels[2].innerHTML,'Vocal 3');
});
test('a track added while recording is not the take; the one that comes with the saved take is',()=>{
 const {state,take}=setup(['a']);assert.equal(take.begin(),1);state.ids=['a','added'];state.labels=rows(12,2);assert.equal(take.row(),2);
 take.finish();assert.equal(take.row(),2);state.ids=['a','added','vocal'];state.labels=rows(12,3);assert.equal(take.row(),2);assert.equal(state.labels.some(label=>label.classList.contains('logic-track-take')),false);take.end();assert.equal(take.row(),null);
});
test('a cancelled take gives its row back; without a free row there is none',()=>{
 const {state,take}=setup(['a']);take.begin();take.end();assert.equal(state.labels[1].classList.contains('logic-track-empty'),true);assert.equal(state.labels[1].closest().classList.contains('logic-empty-row'),true);assert.equal(state.labels[1].dataset.trackKind,'empty');
 assert.equal(setup(['a','b'],2).take.begin(),null);
});
test('the view centres on a take that is out of sight, follows its end, and stops when the person scrolls',()=>{
 const view={scrollLeft:0,scrollTop:0,clientWidth:1000,clientHeight:400,getBoundingClientRect:()=>({left:0,top:0})},clip={left:3000,width:10};
 const grid={isConnected:true,getBoundingClientRect:()=>({left:-view.scrollLeft,top:0,bottom:80,height:80})},element={parentElement:grid,getBoundingClientRect:()=>({left:clip.left-view.scrollLeft,width:clip.width})};
 const follow=new TakeFollow(()=>view);follow.show(element);assert.equal(view.scrollLeft,0);follow.begin();follow.show(element);assert.equal(view.scrollLeft,2500);
 clip.width=900;follow.show(element);assert.equal(view.scrollLeft,3400);view.scrollLeft=100;follow.show(element);clip.width=5000;follow.show(element);assert.equal(view.scrollLeft,100);
});
