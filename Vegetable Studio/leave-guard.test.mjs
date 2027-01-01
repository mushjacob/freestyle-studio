import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';import {askBeforeLeaving} from './leave-guard.js';
test('closing asks while something is not saved, and the view is not shut down before the answer',()=>{
 const target=new EventTarget();let open=true,shut=0;askBeforeLeaving(()=>open,{target});target.addEventListener('beforeunload',()=>shut++);
 const leave=()=>{const event=new Event('beforeunload',{cancelable:true});target.dispatchEvent(event);return event.defaultPrevented;};
 assert.equal(leave(),true);assert.equal(shut,0);open=false;assert.equal(leave(),false);assert.equal(shut,1);
});
test('every view asks, for everything that can be on its way',()=>{
 for(const view of ['.','../Trashlab','../Disabelton','../Illogic Amateur','../Illogic Amateur Classic','../Street Band']){
  const app=readFileSync(new URL(`${encodeURI(view)}/app.js`,import.meta.url),'utf8'),line=app.split('\n').find(text=>text.startsWith('askBeforeLeaving('))||'';
  for(const part of ['engine.held?.any','engine.pending','engine.sending','mixerQueue?.busy','effectEdits?.busy','pluginWindowSaving()','rackEditsQueued.length','slowTakes.any','writesRepeating()'])assert.ok(line.includes(part),view+' '+part);
  assert.match(app,/saved&&!engine\.pending&&!engine\.sending\?engine\.snapshot:null/,view+': an edit on its way is part of what the next one builds on');
 }
});
test('a failure is always shown, however its text reads',()=>{
 for(const view of ['.','../Trashlab','../Disabelton','../Illogic Amateur','../Illogic Amateur Classic','../Street Band']){
  const lines=readFileSync(new URL(`${encodeURI(view)}/app.js`,import.meta.url),'utf8').split('\n'),toast=lines.find(line=>line.startsWith('function toast(')),fail=lines.find(line=>line.startsWith('function fail('));
  assert.ok(toast.includes('if(!failed&&isConfirmation(message))'),view);assert.match(lines.slice(lines.indexOf(fail),lines.indexOf(fail)+30).join('\n'),/toast\(lastOperationError\.message,\{[^}]*failed:true\}\)/,view);
 }
});
