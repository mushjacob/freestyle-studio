/** Recording without a chosen track: Freestyle makes the take's track only when it saves the take. On screen that track is there
 * from the moment Record is pressed: the first free row gets a track header, and the growing take is drawn on it. Display only;
 * the saved track takes the row over. */
export function nextTakeName(names){let last=0;for(const name of names){const match=/^Vocal (\d+)$/.exec(String(name??'').trim());if(match)last=Math.max(last,Number(match[1]));}return`Vocal ${last+1}`;}

export class TakeTrack{
 /** labels(): the track headers on screen; laneIds(): saved tracks by row; names(): their names; headerHtml({track,name,kind}). */
 constructor({labels,laneIds,names,headerHtml}){Object.assign(this,{labels,laneIds,names,headerHtml});this.known=null;this.saving=false;this.before=null;this.name='';}
 get active(){return !!this.known;}
 begin(){this.end();this.known=new Set(this.laneIds());this.saving=false;this.name=nextTakeName(this.names());return this.row();}
 /** Record was stopped: the next track that appears is the take's. Until then a new track is one the person added. */
 finish(){if(this.known){this.row();this.saving=true;}}
 /** The row the take is drawn on, null when there is none. Draws the header when the rows were just drawn again. */
 row(){
  if(!this.known)return null;const ids=this.laneIds();
  if(!this.saving)for(const id of ids)this.known.add(id);
  else{const saved=ids.findIndex(id=>id&&!this.known.has(id));if(saved>=0){this.clear();return saved;}}
  const labels=[...this.labels()],drawn=labels.find(label=>label.classList.contains('logic-track-take'));if(drawn)return Number(drawn.dataset.track);
  const label=labels.find(label=>label.classList.contains('logic-track-empty'));if(!label)return null;
  const track=Number(label.dataset.track),holder=label.ownerDocument.createElement('div');holder.innerHTML=this.headerHtml({track,name:this.name,kind:'audio'});const header=holder.firstElementChild;if(!header)return null;
  const lane=label.closest('.track-lane');this.before={label,className:label.className,html:label.innerHTML,kind:label.dataset.trackKind,lane,empty:!!lane?.classList.contains('logic-empty-row')};
  label.className=header.className+' logic-track-take';label.innerHTML=header.innerHTML;label.dataset.trackKind='audio';label.removeAttribute('aria-hidden');lane?.classList.remove('logic-empty-row');return track;
 }
 clear(){
  const was=this.before;this.before=null;if(!was||!was.label.isConnected||!was.label.classList.contains('logic-track-take'))return;
  was.label.className=was.className;was.label.innerHTML=was.html;was.label.dataset.trackKind=was.kind;was.label.setAttribute('aria-hidden','true');if(was.empty)was.lane?.classList.add('logic-empty-row');
 }
 end(){this.clear();this.known=null;this.saving=false;}
}

/** The Tracks area shows a running take: centred on its start, then along with its end. A scroll by hand ends that. */
export class TakeFollow{
 constructor(view){this.view=view;this.off=true;}
 begin(){this.left=null;this.top=null;this.off=false;}
 end(){this.off=true;}
 show(element){
  const view=this.view(),grid=element?.parentElement;if(this.off||!view||!grid?.isConnected)return;
  const first=this.left===null;if(!first&&(Math.abs(view.scrollLeft-this.left)>2||Math.abs(view.scrollTop-this.top)>2)){this.off=true;return;}
  const box=view.getBoundingClientRect(),row=grid.getBoundingClientRect(),clip=element.getBoundingClientRect(),room=Math.max(80,view.clientWidth-Math.max(0,row.left-box.left+view.scrollLeft)),start=clip.left-row.left,end=start+clip.width;
  if(first){
   if(start<view.scrollLeft||start>view.scrollLeft+room*.7)view.scrollLeft=Math.max(0,start-room/2);
   if(row.top<box.top||row.bottom>box.top+view.clientHeight)view.scrollTop=Math.max(0,row.top-box.top+view.scrollTop-(view.clientHeight-row.height)/2);
  }else if(end>view.scrollLeft+room*.85)view.scrollLeft=end-room/2;
  this.left=view.scrollLeft;this.top=view.scrollTop;
 }
}
