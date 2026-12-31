/** Is this still the project an operation began in? Both are {projectId,trackId,loadVersion,contextVersion}; `captured` may be its JSON.
 * A new project has no track until something is saved in it. Getting its first one is not a change of project: what began before goes on. */
export function sameProjectScope(captured,now){
 const text=JSON.stringify(now);if((typeof captured==='string'?captured:JSON.stringify(captured))===text)return true;
 let was=captured;if(typeof was==='string')try{was=JSON.parse(was);}catch{return false;}
 return !!was&&!!now&&!was.trackId&&!!now.trackId&&JSON.stringify({...was,trackId:now.trackId})===text;
}
