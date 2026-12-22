/** The lane or take an open page is working on can be removed by someone else: when FL Studio adopts a web
 * project, the web template's lane is deleted and FL's Track 1 replaces it. The page then kept sending the
 * removed lane, and its edits failed with "Track not found." and its mixer stayed in the pre-adoption shape.
 *
 * `staleContextTrack(project, trackId)`: the track to reopen the project on when `trackId` is no longer one of
 * `project`'s lanes or takes, else null. Only a project read that lists lanes counts (a partial read says
 * nothing about the lane), and the replacement is picked the way the project is first opened. */
export function staleContextTrack(project,trackId){
 if(!project||typeof trackId!=='string'||!trackId||!Array.isArray(project.lanes)||!project.lanes.length)return null;
 // A pattern context or the backing is not a lane/take id: never stale (as savedHasTrack).
 if(trackId.startsWith('pattern:')||trackId==='backing')return null;
 const live=item=>item&&typeof item.id==='string'&&!item.deleted;
 if(project.lanes.some(lane=>live(lane)&&lane.id===trackId))return null;
 if(Array.isArray(project.clips)&&project.clips.some(clip=>live(clip)&&clip.id===trackId))return null;
 const next=(project.clips||[]).find(clip=>live(clip)&&!clip.isBacking&&clip.id!=='backing')?.id
  ||project.lanes.find(lane=>live(lane)&&lane.id!=='backing')?.id||'';
 return next&&next!==trackId?next:null;
}
