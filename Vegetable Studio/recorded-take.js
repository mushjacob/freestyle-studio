/** Recorded notes exist only on this page until an edit is accepted, and an edit can be refused at any moment (a knob is
 * held, a save or the clipboard is busy). The take waits, silently, and is added as soon as edits are possible. Only when
 * its project is left before that is it given up, and `gone` says so. */
export function addTakeWhenPossible(add,{blocked,sameProject,gone=()=>{},later=setTimeout,gapMs=100}){
 const look=()=>{
  if(!sameProject()){gone();return;}
  if(blocked()||add()===false)later(look,gapMs);
 };
 look();
}
