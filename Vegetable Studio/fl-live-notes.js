/** Piano notes as the live FL room carries them (`pn/<P>/<C>/<id>` = {t,k,l,v,...}): the same key and value the
 * room gets for the same note once the pattern is saved, so the saved note is not sent a second time. Pure. */
export const pyRound=x=>{const f=Math.floor(x),d=x-f;return d>0.5?f+1:d<0.5?f:(f%2===0?f:f+1);};
export function flNoteKeyId(id){
 const text=String(id??'');if(!text)return null;
 if(text.startsWith('fl:')){const live=/^fl:\d+:(.*)$/.exec(text);return live?live[1]:text.slice(3);}
 return 's-'+text.replace(/[^A-Za-z0-9._-]/g,'_').slice(0,40);
}
export function flNoteValue(note,ppq){
 const start=Number(note.start??0),duration=Number(note.duration??.25),pitch=Number(note.pitch??60);
 if(!Number.isFinite(start)||start<0||!Number.isFinite(duration)||duration<=0||!Number.isInteger(pitch))return null;
 const velocity=Number(note.velocity),value={t:pyRound(start*ppq),k:pitch,l:Math.max(1,pyRound(duration*ppq)),v:Math.round((Number.isFinite(velocity)&&velocity?velocity:.8)*1e4)/1e4};
 const extras=note.cloudRaw?.flNote;if(extras&&typeof extras==='object')for(const k of ['pan','fp','rel','mx','my','c'])if(k in extras)value[k]=extras[k];
 if(note.muted===true)value.m=true;
 return value;
}
