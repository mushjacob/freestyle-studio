/** What a sample looks like once its channel settings are applied, for the preview in the channel settings window.
 * A picture of the settings, worked out from the sample's own sound (or from its stored loudness columns while the sound is not
 * there): it is never played. The rules are those of the host contract, "Sampler channels". */
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value)),finite=Number.isFinite;
export const COLUMNS=1088;
/** Longer sounds are drawn from their stored columns: every turn of a knob works the whole sound out again. */
export const MAX_FRAMES=44100*30;

/** The settings that change the picture, with the value of a sample nobody has touched. */
export const SHAPE_REST=Object.freeze({removeDc:false,normalize:false,reverse:false,reversePolarity:false,fadeStereo:false,swapStereo:false,fadeIn:0,fadeOut:0,crossfade:0,trim:0,'fx.boost':0,'fx.clip':false,'fx.eq':0,'fx.ringMix':0,'fx.ringFreq':0,'fx.cut':1,'fx.res':0,'fx.reverb':0,'fx.reverbType':'a','fx.stereoDelay':0,'fx.pogo':0,'stretch.mode':'resample','stretch.pitchCents':0,'stretch.multiplier':1,'stretch.timeBeats':0,'loop.pingPong':false});
export const shapeOf=value=>Object.fromEntries(Object.entries(SHAPE_REST).map(([name,rest])=>[name,value(name)??rest]));

/** Loudness of a fade at `part` (0 the silent end, 1 the open end); a depth above 1 keeps the first stretch silent. */
export const fadeLevel=(depth,part)=>Math.max(0,1-depth*(1-part));
/** Where the Pogo knob reads the sample at `part` of its length: it speeds the sound up or slows it down on the way. */
export function pogoPart(amount,part){
 return amount>0?1-(1-part)**(1+amount):amount<0?part**(1/(1-amount)):part;
}
/** How long the sound is afterwards, compared with the part that was cut out of the file. */
export function stretchFactor(shape,seconds,beatSec=.5){const beats=shape['stretch.timeBeats'];return(beats>0&&seconds>0?beats*beatSec/seconds:1)*shape['stretch.multiplier'];}

const each=(sides,work)=>sides.map((side,index)=>{const out=new Float32Array(side.length);work(side,out,index);return out;});
/** Room at the end for a sound that rings on. */
const longer=(sides,by)=>sides.map(side=>{const out=new Float32Array(side.length+Math.ceil(by));out.set(side);return out;});
const loudest=sides=>{let top=0;for(const side of sides)for(let i=0;i<side.length;i++){const level=Math.abs(side[i]);if(level>top)top=level;}return top;};
/** First and last frame above `quiet`, as [from, to). Everything when nothing is louder. */
function heard(sides,quiet){
 const size=sides[0].length;let from=0,to=size;const loud=i=>sides.some(side=>Math.abs(side[i])>quiet);
 while(from<size&&!loud(from))from++;if(from===size)return[0,size];while(to>from+1&&!loud(to-1))to--;return[from,to];
}
/** Another pitch or length with the shape kept: short overlapping pieces, each read at its own speed. */
function pieces(sides,factor,speed,rate){
 const size=sides[0].length,length=Math.max(1,Math.round(size*factor)),grain=Math.max(32,Math.round(rate*.04)),hop=grain>>1;
 return sides.map(side=>{
  const out=new Float32Array(length);
  for(let at=-hop;at<length;at+=hop){const middle=(at+hop)/factor;for(let i=0;i<grain;i++){const to=at+i;if(to<0||to>=length)continue;const from=Math.round(middle+(i-hop)*speed);if(from>=0&&from<size)out[to]+=side[from]*(1-Math.abs(i-hop)/hop);}}
  return out;
 });
}
function lowPass(side,out,cut,res,rate){
 const hz=Math.min(rate*.45,20*1000**cut),q=.6+4*res,w=2*Math.PI*hz/rate,alpha=Math.sin(w)/2/q,cos=Math.cos(w),a0=1+alpha,b1=(1-cos)/a0,b0=b1/2,a1=-2*cos/a0,a2=(1-alpha)/a0;let x1=0,x2=0,y1=0,y2=0;
 for(let i=0;i<side.length;i++){const x=side[i],y=b0*x+b1*x1+b0*x2-a1*y1-a2*y2;x2=x1;x1=x;y2=y1;y1=y;out[i]=y;}
}
/** A few reflections that die away: enough for the picture of a small room. */
const ECHOES=Array.from({length:14},(_,index)=>[(index+1)**1.35/14**1.35,index%2?-1:1]);

/** The sound between `start` and `end` (parts of the file) as its settings leave it: {sides, seconds, loop, trimmed}.
 * `loop` is the loop that Crossfade writes into the sample, as parts of the result. */
export function shapedSound(sound,{start=0,end=1,shape=SHAPE_REST,beatSec=.5}={}){
 const {sides,rate}=sound??{},size=sides?.[0]?.length;if(!size||!(end>start))return null;
 let now=sides.map(side=>side.subarray(Math.floor(start*size),Math.max(Math.floor(start*size)+1,Math.ceil(end*size)))),loop=null,trimmed=[0,1];
 if(shape.trim>0){const count=now[0].length,[from,to]=heard(now,shape.trim/128);trimmed=[from/count,to/count];now=now.map(side=>side.subarray(from,to));}
 if(shape.removeDc)now=each(now,(side,out)=>{let sum=0;for(const value of side)sum+=value;const mean=sum/side.length;for(let i=0;i<side.length;i++)out[i]=side[i]-mean;});
 if(shape.normalize){const top=loudest(now);if(top>0)now=each(now,(side,out)=>{for(let i=0;i<side.length;i++)out[i]=side[i]/top;});}
 const seconds=now[0].length/rate,factor=stretchFactor(shape,seconds,beatSec),speed=shape['stretch.mode']==='resample'?1:2**(shape['stretch.pitchCents']/1200),played=clamp(factor,.02,64);
 // Resample only changes the speed: the same picture on another time scale. The other modes keep the pitch.
 if(shape['stretch.mode']!=='resample'&&(speed!==1||played!==1)&&now[0].length*played<=MAX_FRAMES*2)now=pieces(now,played,speed,rate);
 const before=now[0].length;
 if(shape['fx.pogo'])now=each(now,(side,out)=>{for(let i=0;i<side.length;i++)out[i]=side[clamp(Math.floor(pogoPart(shape['fx.pogo'],i/side.length)*side.length),0,side.length-1)];});
 if(shape['fx.boost']>0||shape['fx.clip']){const gain=1+16*shape['fx.boost'],limit=shape['fx.clip'];now=each(now,(side,out)=>{for(let i=0;i<side.length;i++)out[i]=limit?clamp(side[i]*gain,-1,1):side[i]*gain;});}
 if(shape['fx.eq']){const keep=.75*shape['fx.eq'];now=each(now,(side,out)=>{let last=0;for(let i=0;i<side.length;i++)out[i]=last=side[i]+keep*last;});}
 if(shape['fx.ringMix']>0){const mix=shape['fx.ringMix'],turn=2*Math.PI*(61+1960*shape['fx.ringFreq'])/rate;now=each(now,(side,out)=>{for(let i=0;i<side.length;i++)out[i]=side[i]*(1-mix+mix*Math.sin(turn*i));});}
 if(shape['fx.cut']<1||shape['fx.res']>0)now=each(now,(side,out)=>lowPass(side,out,shape['fx.cut'],shape['fx.res'],rate));
 if(shape['fx.reverb']>0){const room=(.06+.24*shape['fx.reverb'])*rate,first=.001*rate,other=shape['fx.reverbType']==='b',dry=.6;now=longer(now,room/2);now=each(now,(side,out,index)=>{for(let i=0;i<side.length;i++)out[i]=side[i]*dry;ECHOES.forEach(([part,sign],n)=>{const late=Math.round(first+part*room*(other&&index?1.13:1)),level=sign*.32*10**(-3*part);for(let i=late;i<side.length;i++)out[i]+=side[i-late]*level*(n%3?1:.8);});});}
 if(shape['fx.stereoDelay']){const late=Math.round(Math.abs(shape['fx.stereoDelay'])*.0464*rate),which=shape['fx.stereoDelay']>0?0:1;if(now.length===1)now=[now[0],now[0]];now=longer(now,late).map((side,index)=>{if(index!==which)return side;const out=new Float32Array(side.length);out.set(side.subarray(0,Math.max(0,side.length-late)),Math.min(late,side.length));return out;});}
 if(shape.reverse)now=each(now,(side,out)=>{for(let i=0;i<side.length;i++)out[i]=side[side.length-1-i];});
 if(shape.reversePolarity)now=each(now,(side,out)=>{for(let i=0;i<side.length;i++)out[i]=-side[i];});
 if(shape.fadeStereo){if(now.length===1)now=[now[0],now[0]];now=each(now,(side,out,index)=>{for(let i=0;i<side.length;i++){const turn=Math.PI/2*i/side.length;out[i]=side[i]*(index?Math.sin(turn):Math.cos(turn));}});}
 if(shape.swapStereo&&now.length>1)now=[now[1],now[0]];
 if(shape.fadeIn>0||shape.fadeOut>0)now=each(now,(side,out)=>{for(let i=0;i<side.length;i++){const part=i/side.length;out[i]=side[i]*fadeLevel(shape.fadeIn,part)*fadeLevel(shape.fadeOut,1-part);}});
 if(shape.crossfade>0){
  // The part before the loop comes in over the loop's end, so the jump back is not heard.
  const count=now[0].length,part=Math.max(1,Math.round(shape.crossfade/2*count));loop={start:part/count,end:1};
  now=each(now,(side,out)=>{out.set(side);for(let i=0;i<part;i++){const rise=i/part;out[count-part+i]=side[count-part+i]*(1-rise)+side[i]*rise;}});
 }
 let length=seconds*played*now[0].length/before;
 if(shape['loop.pingPong']){now=now.map(side=>{const out=new Float32Array(side.length*2);out.set(side);for(let i=0;i<side.length;i++)out[side.length+i]=side[side.length-1-i];return out;});length*=2;if(loop)loop={start:loop.start/2,end:1};}
 return{sides:now,seconds:length,loop,trimmed};
}
/** Lowest and highest value of each of `columns` equal parts between `from` and `to`, for every side. */
export function outlines(sides,{from=0,to=1,columns=COLUMNS}={}){
 return sides.map(side=>{
  const low=new Float32Array(columns),high=new Float32Array(columns);
  for(let x=0;x<columns;x++){
   const a=(from+(to-from)*x/columns)*side.length,b=(from+(to-from)*(x+1)/columns)*side.length,first=clamp(Math.floor(a),0,side.length-1),last=clamp(Math.ceil(b)-1,first,side.length-1);let min=Infinity,max=-Infinity;
   for(let i=first;i<=last;i++){const value=side[i];if(value<min)min=value;if(value>max)max=value;}
   low[x]=min;high[x]=max;
  }
  // Neighbours touch, so the line has no gaps when it is steep.
  for(let x=1;x<columns;x++){if(low[x]>high[x-1])low[x]=(low[x]+high[x-1])/2;else if(high[x]<low[x-1])high[x]=(high[x]+low[x-1])/2;}
  return{low,high};
 });
}
export function outlinePath({low,high},width,height){
 const columns=low.length,mid=height/2,fmt=value=>Math.round(value*100)/100,at=x=>fmt((x+.5)*width/columns);let top='',bottom='';
 for(let x=0;x<columns;x++){let a=clamp(high[x],-1,1),b=clamp(low[x],-1,1);const thin=.7/mid;if(a-b<thin){const middle=(a+b)/2;a=middle+thin/2;b=middle-thin/2;}top+=`${x?'L':'M'}${at(x)} ${fmt(mid-a*mid)}`;bottom=`L${at(x)} ${fmt(mid-b*mid)}${bottom}`;}
 return`${top}${bottom}Z`;
}
/** Two sides that look the same are drawn once. */
export const sameSides=sides=>sides.length<2||sides[0]===sides[1]||sides[0].length===sides[1].length&&sides[0].every((value,index)=>Math.abs(value-sides[1][index])<.004);
/** A stand-in for the sound from its stored loudness columns, until the sound itself is there: up and down in turn. */
export function soundFromColumns(peaks,seconds){
 if(!Array.isArray(peaks)||peaks.length<2)return null;const each=4,side=new Float32Array(peaks.length*each);for(let i=0;i<side.length;i++)side[i]=(Number(peaks[Math.floor(i/each)])||0)*(i%2?-1:1);
 return{sides:[side],rate:finite(seconds)&&seconds>0?side.length/seconds:44100,rough:true};
}

/** The play cursor of one audition: where the sound is, as a part of the shown sample, or null before it is heard and after it. */
export class PlayCursor{
 constructor({now=()=>performance.now()}={}){this.now=now;this.run=null;}
 start({seconds,delaySec=0,from=0}){this.run=seconds>0?{at:this.now()+Math.max(0,delaySec)*1000,seconds,from:clamp(from,0,1)}:null;return!!this.run;}
 stop(){this.run=null;}
 part(){
  const run=this.run;if(!run)return null;const at=run.from+(this.now()-run.at)/1000/run.seconds;
  if(at>=1){this.run=null;return null;}return at<run.from?null:at;
 }
 get active(){return!!this.run;}
}
