import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
/** The queue of the plugin tools window, taken from the file as it is and run without a page. */
function queue(plugins){
 const source=readFileSync(new URL('./mixer-tools.js',import.meta.url),'utf8'),from=source.indexOf('let line=Promise.resolve(),waiting=0'),to=source.indexOf("$('.mix-close').onclick",from);assert.ok(from>0&&to>from);
 const listeners={},dialog={isConnected:true,addEventListener:(name,fn)=>{listeners[name]=fn;}},shown=[],drawn=[],controller={plugins,target:{kind:'lane',id:'a'},tab:'slots'};
 const made=new Function('unsaved','controller','dialog','status','render','identity',source.slice(from,to)+'return{run,now,place};')(0,controller,dialog,(text,bad)=>shown.push([text,!!bad]),()=>{drawn.push(1);return{};},row=>row?.id);
 return{...made,controller,dialog,listeners,shown,drawn};
}
const slot=ms=>new Promise(resolve=>setTimeout(resolve,ms));
test('the plugin tools window stays usable while it saves',async()=>{
 const css=readFileSync(new URL('./mixer-tools.css',import.meta.url),'utf8'),js=readFileSync(new URL('./mixer-tools.js',import.meta.url),'utf8');assert.equal(/mix-working/.test(css+js),false);
 const eq={id:'eq',index:0},comp={id:'comp',index:1},q=queue([eq,comp]),done=[];
 const first=q.run(async()=>{await slot(15);q.controller.plugins=[{id:'comp',index:0},{id:'eq',index:1}];done.push('moved');}),second=q.run(()=>{done.push('bypass '+q.now(eq).index);});
 await Promise.all([first,second]);assert.deepEqual(done,['moved','bypass 1'],'in order, and on the plugin that was clicked');assert.equal(q.drawn.length,1,'drawn once, when all is done');assert.equal(q.shown.at(-1)[0],'Cloud mixer updated');
});
test('a refused action does not stop the next one; another insert takes no click meant for the last one',async()=>{
 const q=queue([]),done=[];await Promise.all([q.run(async()=>{throw new Error('Refused.');}),q.run(()=>{done.push('next');})]);assert.deepEqual(done,['next']);assert.deepEqual(q.shown.at(-1),['Refused.',true],'still to be read when the next one is done');
 await Promise.all([q.run(async()=>{await slot(5);q.controller.target={kind:'lane',id:'b'};},{anywhere:true}),q.run(()=>{done.push('wrong insert');})]);assert.deepEqual(done,['next']);
 assert.equal(q.drawn.length,2,'drawn for the other insert, so that the clicked button does not stay turned over');assert.equal(q.shown.at(-1)[0],'Cloud mixer updated');
 await q.run(()=>{done.push('b');});assert.deepEqual(done,['next','b']);
});
test('a slider in the hand is not drawn away',async()=>{
 const q=queue([]);q.listeners.pointerdown({target:{closest:()=>({})}});await q.run(()=>{});assert.equal(q.drawn.length,0);q.listeners.pointerup({});await slot(5);assert.equal(q.drawn.length,1);
});
