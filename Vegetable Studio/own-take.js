/** A note take that gets a clip (and mostly a pattern) of its own only draws them until it is over. Nothing of it is sent meanwhile:
 * whatever else is edited during the take is saved without it, and the take itself is one save and one Undo step at its end.
 * A take without a note leaves nothing behind. */
export class OwnTake{
 constructor(){this.now=null;}
 /** `pattern`: the new pattern, or null when the take uses an empty one that is there already. */
 begin({projectId,pattern=null,clip}){this.now={projectId,pattern,clip,before:null,shown:false};return this.now;}
 end(){const now=this.now;this.now=null;return now;}
 /** The project as it is drawn. `selected`: the pattern selected on screen; the person may look at another one during the take. */
 show(project,selected=null){
  const {now}=this;if(!now||!project||(project.cloud?.projectId||project.id)!==now.projectId)return project;const {pattern,clip}=now;
  if(pattern){
   if(!project.patterns.some(item=>item.id===pattern.id))project.patterns=[...project.patterns,pattern];
   if(!now.shown||selected===pattern.id){if(project.selectedPattern!==pattern.id)now.before=project.selectedPattern;project.selectedPattern=pattern.id;}
  }
  if(!project.clips.some(item=>item.id===clip.id))project.clips=[...project.clips,clip];
  now.shown=true;return project;
 }
 /** The same project without the take: what may be saved, and what is drawn again when nothing was played. */
 without(project){
  const {now}=this;if(!now||!project)return project;const {pattern,clip}=now;
  if(!project.clips?.some(item=>item.id===clip.id)&&!(pattern&&project.patterns?.some(item=>item.id===pattern.id)))return project;
  const patterns=pattern?project.patterns.filter(item=>item.id!==pattern.id):project.patterns;
  return{...project,patterns,clips:project.clips.filter(item=>item.id!==clip.id),selectedPattern:pattern&&project.selectedPattern===pattern.id?patterns.find(item=>item.id===now.before)?.id??patterns[0]?.id:project.selectedPattern};
 }
}

/** Puts the finished take into the project: its pattern with whatever was drawn into it meanwhile, unless that is there, its notes,
 * and its clip, as long as the pattern.
 * `grow(pattern,notes)` makes the pattern as long as its notes need. Returns what takes it back when the edit is refused. */
export function placeOwnTake(project,{own,patternId,channelId,notes},{grow=()=>{},lengthOf}){
 const {patterns,clips,selectedPattern}=project;let pattern=patterns.find(item=>item.id===patternId);
 if(!pattern){pattern=structuredClone(own.pattern);project.patterns=[...patterns.filter(item=>item.id!=='empty'),pattern];project.selectedPattern=pattern.id;}
 pattern.notes[channelId]=[...pattern.notes[channelId]||[],...structuredClone(notes)];grow(pattern,pattern.notes[channelId]);
 project.clips=[...clips,{...own.clip,patternId:pattern.id,length:lengthOf(pattern)}];
 return()=>Object.assign(project,{patterns,clips,selectedPattern});
}
