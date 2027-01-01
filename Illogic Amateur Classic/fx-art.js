/** The moving pictures in the windows of Freestyle's own effects: what the settings do, drawn as SVG strings.
 *
 * Every picture gets `x`, the effect's settings (`x.at(id)` as a turn 0…1, `x.value(id)` in its unit, both with a fallback), the box
 * (w × h) and `t`, seconds since the window opened, for the ones that move. Pure functions, no DOM, no sound: they explain a
 * setting, they do not measure the audio. */
const n=value=>Number((Number.isFinite(value)?value:0).toFixed(1)),clamp=(value,min=0,max=1)=>Math.max(min,Math.min(max,value)),TAU=Math.PI*2;
export const path=(points,close=false)=>points.length?`M${points.map(([x,y])=>`${n(x)} ${n(y)}`).join('L')}${close?'Z':''}`:'';
const curve=(w,step,fn)=>{const points=[];for(let x=0;x<=w;x+=step)points.push([x,fn(x,x/w)]);return points;};
const line=(points,cls='line',extra='')=>`<path class="${cls}" d="${path(points)}" ${extra}/>`,area=(points,cls='area')=>`<path class="${cls}" d="${path(points,true)}"/>`;
const text=(x,y,words,cls='tag')=>`<text class="${cls}" x="${n(x)}" y="${n(y)}">${words}</text>`,dot=(x,y,r=5,cls='grip')=>`<circle class="${cls}" cx="${n(x)}" cy="${n(y)}" r="${r}"/>`;
const mesh=(w,h,cols,rows)=>{let d='';for(let i=1;i<cols;i++)d+=`M${n(w*i/cols)} 0V${h}`;for(let i=1;i<rows;i++)d+=`M0 ${n(h*i/rows)}H${w}`;return`<path class="mesh" d="${d}"/>`;};
/** Fixed "random" numbers, so a picture does not flicker. */
const seeded=seed=>()=>(seed=(seed*16807)%2147483647)/2147483647;
const HITS=(()=>{const next=seeded(11);return Array.from({length:96},(_,i)=>{const beat=i%24,hit=Math.exp(-beat/5)*(i<24?1:i<48?.62:i<72?.9:.5);return clamp(hit*(.72+next()*.28)+next()*.05);});})();
const logHz=(hz,w)=>Math.log(clamp(hz,20,20000)/20)/Math.log(1000)*w;
const hzMarks=(w,h)=>[[100,'100'],[1000,'1k'],[10000,'10k']].map(([hz,label])=>`<path class="mesh" d="M${n(logHz(hz,w))} 0V${h}"/>${text(logHz(hz,w)+3,h-4,label)}`).join('');

/** Needle instrument: `at` 0…1 over the scale. */
export function meter(w,h,at,words='VU'){
 const cx=w/2,cy=h*1.12,r=h*.98,angle=part=>(-50+100*part)*Math.PI/180,point=(part,radius)=>[cx+Math.sin(angle(part))*radius,cy-Math.cos(angle(part))*radius],ticks=Array.from({length:11},(_,i)=>path([point(i/10,r*.9),point(i/10,r*(i%5?.96:1))])).join('');
 return`<rect class="glass" width="${w}" height="${h}" rx="4"/><path class="scale" d="${path(Array.from({length:21},(_,i)=>point(i/20,r*.9)))}"/><path class="scale hot" d="${path(Array.from({length:7},(_,i)=>point(.7+i*.05,r*.9)))}"/><path class="scale" d="${ticks}"/>${text(cx,h*.72,words,'tag mid')}<path class="needle" d="${path([point(at,r*.12),point(at,r*.97)])}"/>`;
}
const drive=(value,amount,skew=0)=>{const gain=1+amount*14,bias=skew*.5;return(Math.tanh((value+bias)*gain)-Math.tanh(bias*gain))/Math.tanh(gain);};

const fade=(x,w,h,out)=>{
 const part=clamp(x.value('duration_sec',2)/30)**.6,mid=h/2,step=w/HITS.length,gain=at=>clamp((out?1-at:at)/Math.max(.004,part)),edge=(out?1-part:part)*w,row=(cls,level)=>`<path class="hits wide ${cls}" d="${HITS.map((_,i)=>{const size=(.55+.4*Math.abs(Math.sin(i*1.31)))*level((i+.5)/HITS.length)*mid*.9;return`M${n((i+.5)*step)} ${n(mid-size)}V${n(mid+size)}`;}).join('')}"/>`;
 return`${row('ghost',()=>1)}${row('',gain)}<path class="limit" d="${out?`M0 6H${n(edge)}L${w} ${n(mid)}`:`M0 ${n(mid)}L${n(edge)} 6H${w}`}"/>${dot(edge,6,6)}`;
};
/** One band of an equaliser in dB, `far` from its frequency (natural logarithm: 0.69 is an octave). `shape` counts as Freestyle does. */
export function bandCurve({gain,q=.7,shape=0},far){
 const rise=soft=>1/(1+Math.exp(-far*soft)),bump=Math.exp(-((far*1.6)**2))*gain*.25,pass=(ratio,width)=>-10*Math.log10(Math.max(1e-9,(1-ratio**2)**2+(ratio/width)**2));
 switch(shape){
  case 3:return gain/(1+(Math.abs(far)*Math.max(.25,q)*1.2)**6);
  case 4:return gain*(1-rise(3.2));case 5:return gain*(1-rise(3.2))-bump;case 6:return gain*(1-rise(2));case 14:return gain*(1-rise(1.3));
  case 7:return gain*rise(3.2);case 8:return gain*rise(3.2)-bump;case 9:return gain*rise(2);case 15:return gain*rise(1.3);
  case 10:return pass(Math.exp(far),.707);case 11:return pass(Math.exp(far),Math.max(.3,q));case 12:return pass(Math.exp(-far),.707);case 13:return pass(Math.exp(-far),Math.max(.3,q));
  default:return gain*Math.exp(-((Math.abs(far)*Math.max(.25,q)**.75)**2));
 }
}
export const ARTS={
 /** Reverb: a room that grows; the walls get darker with damping, the tail longer with size. */
 room(x,{w,h,t}){
  const size=x.at('size_pct',.5),damp=x.at('damping_pct',.5),wide=x.at('width_pct',1),mix=x.at('mix_pct',.3),cx=w*.33,cy=h*.52,a=(.34+.62*size)*h*.62,b=a*(.55+.65*wide),d=a*.42,front=[[cx-b,cy-a*.62],[cx+b*.55,cy-a*.62],[cx+b*.55,cy+a*.7],[cx-b,cy+a*.7]],back=front.map(([px,py])=>[px+d*1.15,py-d*.62]);
  const wall=(points,level)=>`<path class="wall" style="fill-opacity:${n(100*level*(1-.72*damp))/100}" d="${path(points,true)}"/>`,edges=[0,1,2,3].map(i=>path([front[i],back[i]])).join('')+path(back,true);
  let rays='';const next=seeded(5);for(let i=0;i<9;i++){const phase=(t*.35*(1.4-size)+i/9)%1,ang=next()*TAU,sx=cx-b*.2,sy=cy+a*.1,r=phase*(a+b)*.62,fade=(1-phase)*(1-.6*damp)*mix;rays+=`<circle class="ray" style="opacity:${n(100*fade)/100}" cx="${n(sx+Math.cos(ang)*r*.9)}" cy="${n(sy+Math.sin(ang)*r*.55)}" r="${n(1.6+2*(1-phase))}"/>`;}
  const left=w*.66,right=w-10,floor=h-20,tail=.12+.88*size,bars=Array.from({length:34},(_,i)=>{const part=i/33,level=(i?.92:1)*Math.exp(-part*5/tail)*(1-damp*.5*part);return`<rect class="bar${i?'':' dry'}" x="${n(left+part*(right-left))}" y="${n(floor-level*(h-46)*(i?mix**.5:1))}" width="3" height="${n(level*(h-46)*(i?mix**.5:1))}"/>`;}).join('');
  return`${wall([back[0],back[1],back[2],back[3]],.34)}${wall([front[0],back[0],back[3],front[3]],.26)}${wall([front[3],back[3],back[2],front[2]],.18)}<path class="line thin" d="${edges}"/><path class="line" d="${path(front,true)}"/>${rays}${bars}<path class="line thin" d="M${n(left-6)} ${floor}H${right}"/>${text(left,h-6,'decay')}`;
 },
 /** Autotune: the sung line and the line it is pulled to, on the notes of the chosen scale. */
 tuner(x,{w,h}){
  const notes=x.notes(),rows=12,row=h/rows,speed=1-x.at('retune_speed',.3),keys=Array.from({length:rows},(_,i)=>{const pitch=11-i,black=[1,3,6,8,10].includes(pitch),on=notes.has(pitch);return`<rect class="lane${on?' on':''}" x="58" y="${n(i*row)}" width="${w-58}" height="${n(row-1)}"/><rect class="key${black?' black':''}${on?' on':''}" x="0" y="${n(i*row)}" width="${black?38:56}" height="${n(row-1)}" rx="1.5"/>${text(black?6:42,(i+.78)*row,NOTE_NAMES[pitch],'tag key-name')}`;}).join('');
  const sung=part=>5.4+3.6*Math.sin(part*7.2)+1.5*Math.sin(part*17+1)+.28*Math.sin(part*96),near=value=>{let best=value,gap=99;for(let p=-1;p<13;p++)if(notes.has((p+12)%12)&&Math.abs(p-value)<gap){gap=Math.abs(p-value);best=p;}return best;};
  const y=value=>h-(value+.5)*row,span=w-70,raw=[],fixed=[];let held=near(sung(0));for(let i=0;i<=220;i++){const part=i/220,to=near(5.4+3.6*Math.sin(part*7.2)+1.5*Math.sin(part*17+1)),pull=.012+.6*speed**2.2;held+=(to-held)*pull;const mixed=held*(.25+.75*speed)+sung(part)*(.75-.75*speed);raw.push([62+part*span,y(sung(part))]);fixed.push([62+part*span,y(mixed)]);}
  return`${keys}${line(raw,'line ghost')}${line(fixed,'line strong')}`;
 },
 /** Compressor: the curve from loud in to less loud out, with its corner on a handle, and what happens over time. */
 squash(x,{w,h}){
  const box=h,threshold=x.at('threshold_db',.6),ratio=Math.max(1,x.value('ratio',4)),knee=.02+.22*x.at('knee_db',.3),gain=x.at('makeup_db',0)*.35,out=level=>{const over=level-threshold;if(over<=-knee)return level;if(over>=knee)return threshold+over/ratio;return level+(1/ratio-1)*(over+knee)**2/(4*knee);};
  const at=level=>[level*box,h-clamp(out(level)+gain)*h],points=Array.from({length:61},(_,i)=>at(i/60)),left=box+18,span=w-left-6,attack=.004+.09*x.at('attack_ms',.3),release=.01+.24*x.at('release_ms',.4),floor=h-12;
  let held=0;const before=[],after=[];for(let i=0;i<HITS.length;i++){const level=HITS[i],want=Math.max(0,level-out(level));held+=(want-held)*(want>held?clamp(.02/attack):clamp(.012/release));const px=left+i/HITS.length*span;before.push([px,level]);after.push([px,clamp(level-held+gain)]);}
  const bars=(list,cls)=>`<path class="${cls}" d="${list.map(([px,level])=>`M${n(px)} ${n(floor)}V${n(floor-level*(h-26))}`).join('')}"/>`;
  return`<rect class="well" width="${box}" height="${h}" rx="3"/>${mesh(box,h,6,6)}<path class="line ghost" d="M0 ${h}L${box} 0"/><path class="mesh accent" d="M${n(threshold*box)} 0V${h}"/>${area([[0,h],...points,[box,h]])}${line(points,'line strong')}${dot(...at(threshold),6)}${bars(before,'hits ghost')}${bars(after,'hits')}<path class="line thin" d="M${left} ${n(floor-threshold*(h-26))}H${w-6}"/>${text(left,11,'before and after')}`;
 },
 /** Vintage units: a needle that drops as the level is held back. */
 needle(x,{w,h,t}){const push=x.at('input_db',.5),pull=clamp(.15+.75*push+.05*Math.sin(t*5.2)*Math.exp(-(t*1.4%1)*3)-.12*Math.exp(-(t*1.4%1)*5)*push);return meter(w,h,pull,'gain reduction');},
 /** Limiter: peaks under a ceiling that can be dragged; what is above it is cut off. */
 ceiling(x,{w,h}){
  const top=x.at('ceiling_db',1),gain=1+2.6*x.at('gain_db',0),limit=.28+.7*top,mid=h/2,step=w/HITS.length,y=level=>level*mid*.96;let over='',kept='';
  HITS.forEach((level,i)=>{const loud=clamp(level*.62*gain,0,1.08),cut=Math.min(loud,limit),px=n((i+.5)*step);kept+=`M${px} ${n(mid-y(cut))}V${n(mid+y(cut))}`;if(loud>limit)over+=`M${px} ${n(mid-y(loud))}V${n(mid-y(limit))}M${px} ${n(mid+y(limit))}V${n(mid+y(loud))}`;});
  return`${mesh(w,h,8,4)}<path class="hits wide" d="${kept}"/><path class="hits wide hot" d="${over}"/><path class="limit" d="M0 ${n(mid-y(limit))}H${w}M0 ${n(mid+y(limit))}H${w}"/>${dot(w-14,mid-y(limit),6)}${text(6,mid-y(limit)+(mid-y(limit)<16?13:-4),'ceiling')}`;
 },
 /** Transient shaper: the attack and the body of one hit, each with its own height. */
 punch(x,{w,h}){
  const attack=x.at('transient_db',.5)*2,body=x.at('sustain_db',.5)*2,floor=h-14,shape=(a,b)=>curve(w,3,(px,part)=>{const rise=clamp(part/.05),spike=Math.exp(-Math.max(0,part-.05)*22)*a,tail=Math.exp(-Math.max(0,part-.05)*(4.4-1.5*(b-1)))*.62*b;return floor-clamp(rise*(spike*.42+tail),0,1.05)*(h-26);}),now=shape(attack,body);
  return`${mesh(w,h,8,4)}${line(shape(1,1),'line ghost')}<clipPath id="fx-hit"><rect width="${n(w*.2)}" height="${h}"/></clipPath><clipPath id="fx-body"><rect x="${n(w*.2)}" width="${n(w*.8)}" height="${h}"/></clipPath><g clip-path="url(#fx-body)">${area([[0,floor],...now,[w,floor]])}</g><g clip-path="url(#fx-hit)">${area([[0,floor],...now,[w,floor]],'area hot')}</g>${line(now,'line strong')}${text(8,14,'attack')}${text(w*.24,14,'sustain')}`;
 },
 /** Exciter: harmonics that light up above the tuned frequency. */
 sparkle(x,{w,h,t}){
  const from=logHz(x.value('tune_hz',4000),w),amount=x.at('harmonics_pct',.4),mix=x.at('mix_pct',.5),count=46,step=w/count;let base='',high='';const next=seeded(23);
  for(let i=0;i<count;i++){const px=(i+.5)*step,level=(.75-.55*i/count)*(.7+.3*next()),extra=px>from?amount*mix*(.45+.55*next())*(.86+.14*Math.sin(t*6+i*2.1)):0;base+=`M${n(px)} ${h-14}V${n(h-14-level*(h-34)*.8)}`;if(extra)high+=`M${n(px)} ${n(h-14-level*(h-34)*.8)}v${n(-extra*(h-34)*.75)}`;}
  return`${hzMarks(w,h)}<path class="hits wide ghost" style="stroke-width:${n(step*.55)}" d="${base}"/><path class="hits wide hot glow" style="stroke-width:${n(step*.55)}" d="${high}"/><path class="limit" d="M${n(from)} 0V${h-14}"/>${dot(from,12,6)}`;
 },
 /** Feedback suppressor: narrow notches that find the ringing frequencies. */
 notches(x,{w,h,t}){
  const amount=x.at('amount_pct',.5),spots=[.16,.27,.41,.53,.66,.79],deep=spots.map((at,i)=>clamp(amount*spots.length*1.05-i*.62)*.82),y=part=>{let level=0;spots.forEach((at,i)=>{level-=deep[i]*Math.exp(-(((part-at)*w/7)**2));});return h*.2-level*h*.66;},peaks=spots.map((at,i)=>{const ring=(1-deep[i])*(.5+.5*Math.sin(t*3+i))*.5+.12;return`<path class="ring" style="opacity:${n(100*(1-deep[i]))/100}" d="M${n(at*w)} ${h-14}V${n(h-14-ring*h*.7)}"/>`;}).join(''),points=curve(w,2,(px,part)=>y(part));
  return`${hzMarks(w,h)}${peaks}${area([[0,0],...points,[w,0]],'area')}${line(points,'line strong')}`;
 },
 /** Cabinet: a speaker and the microphone in front of it. */
 speaker(x,{w,h,t}){
  const mic=x.at('position_pct',.3),mix=x.at('mix_pct',1),cx=w*.36,cy=h/2,r=h*.45,move=1+.012*Math.sin(t*22)*mix,rings=[1,.86,.7,.52,.3].map((part,i)=>`<circle class="cone c${i}" cx="${n(cx)}" cy="${n(cy)}" r="${n(r*part*(i>1?move:1))}"/>`).join(''),mx=cx+(mic*.86)*r,my=cy-mic*.22*r;
  return`<rect class="grille" width="${w}" height="${h}" rx="4"/>${rings}<g class="mic" transform="translate(${n(mx)} ${n(my)})"><path d="M0 0L${n(w-mx)} ${n(-my*.35)}" class="arm"/><rect x="-9" y="-13" width="30" height="26" rx="9"/><path class="line thin" d="M-3 -12V12M3 -13V13M9 -13V13"/></g>${text(12,h-10,mic<.34?'centre':mic<.67?'edge of the cap':'edge of the cone')}`;
 },
 /** Amplifier: tubes that glow with the drive, over the tone of the three knobs. */
 tubes(x,{w,h,t}){
  const heat=x.at('drive_db',.3),tone=['bass_db','mid_db','treble_db','presence_db'].map(id=>x.at(id,.5)-.5),y=part=>h*.5-[.08,.42,.74,.93].reduce((sum,at,i)=>sum+tone[i]*Math.exp(-(((part-at)*5.2)**2)),0)*h*.82,points=curve(w,4,(px,part)=>y(part)),count=4;
  const tubes=Array.from({length:count},(_,i)=>{const cx=w*(i+.5)/count,glow=.18+.82*heat*(.93+.07*Math.sin(t*9+i*1.7));return`<g transform="translate(${n(cx)} 0)">${[[.5,.42,.14],[.34,.36,.2],[.2,.3,.34]].map(([rx,ry,part])=>`<ellipse class="heat" style="opacity:${n(100*glow*part)/100}" cx="0" cy="${n(h*.56)}" rx="${n(h*rx)}" ry="${n(h*ry)}"/>`).join('')}<path class="tube" d="M-17 ${h-8}V${n(h*.34)}C-17 ${n(h*.1)} 17 ${n(h*.1)} 17 ${n(h*.34)}V${h-8}Z"/><path class="wire" style="opacity:${n(100*glow)/100}" d="M-7 ${h-14}V${n(h*.42)}L0 ${n(h*.32)}L7 ${n(h*.42)}V${h-14}"/></g>`;}).join('');
  return`${tubes}${line(points,'line strong')}`;
 },
 /** Stereo width: how far low and high sounds reach to the sides. */
 field(x,{w,h}){
  const low=x.at('lower_width_pct',.5),high=x.at('upper_width_pct',.5),cx=w/2,cy=h-12,r=h-26,fan=(part,radius,cls)=>{const a=part*Math.PI/2,points=[[cx,cy]];for(let i=0;i<=30;i++){const at=-a+2*a*i/30;points.push([cx+Math.sin(at)*radius*1.5,cy-Math.cos(at)*radius]);}return area(points,cls);};
  const arc=radius=>path(Array.from({length:41},(_,i)=>{const at=-Math.PI/2+Math.PI*i/40;return[cx+Math.sin(at)*radius*1.5,cy-Math.cos(at)*radius];}));
  return`<path class="mesh" d="${arc(r)}${arc(r*.66)}${arc(r*.33)}M${cx} ${cy}V${n(cy-r)}"/>${fan(high,r,'area')}${fan(low,r*.62,'area hot')}${text(cx-r*1.5,cy+10,'L')}${text(cx+r*1.5-6,cy+10,'R')}${text(cx+5,cy-r*.68,'low')}${text(cx+5,cy-r+10,'high')}`;
 },
 /** Distortion: the wave before and after, bent by the drive. */
 bend(x,{w,h}){
  const amount=x.at('drive_db',.4),mix=x.at('mix_pct',1),tone=x.at('tone_hz',.7),wave=part=>Math.sin(part*TAU*2.5)*.86,soft=2+Math.round((1-tone)*14),raw=curve(w,2,(px,part)=>h/2-wave(part)*h*.44),hot=curve(w,2,(px,part)=>{let sum=0;for(let i=-soft;i<=soft;i++)sum+=drive(wave(part+i/w),amount**1.4*1.6);return h/2-(sum/(2*soft+1)*mix+wave(part)*(1-mix))*h*.44;});
  return`${mesh(w,h,10,4)}${line(raw,'line ghost')}${area([[0,h/2],...hot,[w,h/2]],'area hot')}${line(hot,'line strong glow')}`;
 },
 /** Clip distortion: in against out, uneven above and below with the symmetry. */
 clipper(x,{w,h}){
  const amount=x.at('drive_pct',.4),skew=x.at('symmetry_pct',.5)-.5,box=h,at=value=>[(value+1)/2*box,h/2-clamp(drive(value,amount*1.5,skew*1.4),-1,1)*h*.46],shape=Array.from({length:81},(_,i)=>at(i/40-1)),left=box+18,span=w-left-4,wave=curve(span,2,(px,part)=>h/2-clamp(drive(Math.sin(part*TAU*2)*.9,amount*1.5,skew*1.4),-1,1)*h*.42).map(([px,py])=>[px+left,py]);
  return`<rect class="well" width="${box}" height="${h}" rx="3"/>${mesh(box,h,4,4)}<path class="line ghost" d="M0 ${h}L${box} 0"/>${line(shape,'line strong')}${dot(...at(.5),6)}<path class="mesh" d="M${left} ${h/2}H${w-4}"/>${area([[left,h/2],...wave,[w-4,h/2]],'area hot')}${line(wave,'line')}`;
 },
 /** Bitcrusher: a smooth wave turned into blocks. */
 blocks(x,{w,h}){
  const coarse=x.at('downsample',.3),bits=x.value('bit_depth',8),mix=x.at('mix_pct',1),step=Math.max(3,4+coarse*46),levels=Math.max(2,2**clamp(bits,1,7)),wave=part=>Math.sin(part*TAU*1.6)*.6+Math.sin(part*TAU*4.1+1)*.24;let cells='',edge='';
  for(let px=0;px<w;px+=step){const value=Math.round(wave(px/w)*levels/2)/(levels/2),top=h/2-value*h*.46;cells+=`<rect class="cell" x="${n(px)}" y="${n(Math.min(top,h/2))}" width="${n(step-1)}" height="${n(Math.max(2,Math.abs(top-h/2)))}"/>`;edge+=`${px?'V':'M0 '}${n(top)}H${n(Math.min(w,px+step))}`;}
  return`${line(curve(w,3,(px,part)=>h/2-wave(part)*h*.46),'line ghost')}<g style="opacity:${n(100*(.25+.75*mix))/100}">${cells}</g><path class="line strong" d="${edge}"/>`;
 },
 /** Chorus: several voices that drift apart. */
 voices(x,{w,h,t}){
  const depth=x.at('depth_pct',.5),rate=x.value('rate_hz',1),spread=x.at('spread_deg',.5),mix=x.at('mix_pct',.5),count=5;let out='';
  for(let i=count-1;i>=0;i--){const shift=(i-(count-1)/2)*spread*.9;out+=line(curve(w,4,(px,part)=>h/2+(i-(count-1)/2)*(4+13*spread)+Math.sin(part*TAU*1.7+t*rate*1.6+shift*2)*depth*h*.26*Math.sin(part*Math.PI)),i===(count-1)/2?'line strong':'line voice',i===(count-1)/2?'':`style="opacity:${n(100*(.2+.7*mix))/100}"`);}
  return out;
 },
 /** Advanced chorus: a ribbon of voices turning around each other. */
 ribbon(x,{w,h,t}){
  const depth=x.at('depth_pct',.5),rate=x.value('rate_hz',1),mix=x.at('mix_pct',.5);let strands='',ties='';for(const k of[0,1,2])strands+=line(curve(w,4,(px,part)=>h/2+Math.sin(part*TAU*2+t*rate*1.3+k*TAU/3)*h*(.07+.36*depth)),`line${k?' voice':' strong'}`,`style="opacity:${k?n(100*(.25+.75*mix))/100:1}"`);
  for(let px=6;px<w;px+=13){const part=px/w,a=h/2+Math.sin(part*TAU*2+t*rate*1.3)*h*(.07+.36*depth),b=h/2+Math.sin(part*TAU*2+t*rate*1.3+TAU/3)*h*(.07+.36*depth);ties+=`M${n(px)} ${n(a)}V${n(b)}`;}return`<path class="mesh" d="${ties}"/>${strands}`;
 },
 /** Phaser: notches that sweep through the frequencies. */
 sweep(x,{w,h,t}){
  const centre=logHz(x.value('centre_hz',900),w)/w,depth=x.at('depth_oct',.5)*.22,rate=x.value('rate_hz',.5),sharp=x.at('feedback_pct',.4),mix=x.at('mix_pct',.5),now=centre+Math.sin(t*rate*TAU*.5)*depth,y=(part,at)=>{let level=0;for(let i=-1;i<=1;i++){const gap=(part-at-i*.13)*w/(26-15*sharp);level-=.72*mix*2*Math.exp(-gap*gap)/(1+.15*Math.abs(i));}return h*.24-clamp(level,-1,0)*h*.6;};
  const trail=[.28,.18,.09].map((late,i)=>line(curve(w,4,(px,part)=>y(part,centre+Math.sin((t-late)*rate*TAU*.5)*depth)),'line voice',`style="opacity:${n(100*(.12+.1*i))/100}"`)).join(''),points=curve(w,3,(px,part)=>y(part,now));
  return`${hzMarks(w,h)}${trail}${area([[0,h],...points,[w,h]])}${line(points,'line strong')}${dot(now*w,h*.12,5)}`;
 },
 /** Tremolo: the level of the left and the right side over two beats. */
 sway(x,{w,h,t}){
  const depth=x.at('depth_pct',.6),rate=x.value('rate_hz',4),apart=x.value('stereo_deg',0)*Math.PI/180,kind=Math.round(x.value('shape',0)),shape=angle=>{const at=((angle/TAU)%1+1)%1;return kind===1?1-4*Math.abs(at-.5):kind===2?(at<.5?1:-1):kind>=3?1-2*at:Math.sin(angle);},cycles=clamp(rate,.3,12)*.75,row=(top,phase,cls)=>{const size=h/2-10,mid=top+size/2;let d='';for(let px=2;px<w;px+=5){const level=(1-depth*(.5+.5*shape(px/w*TAU*cycles+phase+t*rate*.6)))*(.8+.2*Math.sin(px*1.9));d+=`M${px} ${n(mid-level*size*.48)}V${n(mid+level*size*.48)}`;}return`<path class="hits wide ${cls}" d="${d}"/>`;};
  return`${row(4,0,'')}${row(h/2+6,apart,'hot')}<path class="mesh" d="M0 ${h/2}H${w}"/>${text(4,13,'L')}${text(4,h/2+15,'R')}`;
 },
 /** Pumping: the level that dips on every beat. */
 duck(x,{w,h,t}){
  const depth=x.at('depth_pct',.6),phase=x.at('phase_deg',0),rate=x.value('rate_hz',2),beats=4,level=part=>{const at=((part*beats+phase)%1+1)%1;return 1-depth*Math.exp(-at*4.2)*(1-Math.exp(-at*60)*.9);},points=curve(w,2,(px,part)=>h-14-level(part)*(h-34)),head=(t*rate/beats)%1;
  return`${Array.from({length:beats},(_,i)=>`<path class="mesh accent" d="M${n(w*i/beats)} 0V${h}"/>`).join('')}${area([[0,h-14],...points,[w,h-14]])}${line(points,'line strong')}${dot(head*w,h-14-level(head)*(h-34),5)}`;
 },
 /** Envelope filter: a peak that opens with the playing, and moves with the LFO. */
 mouth(x,{w,h,t}){
  const hz=x.value('frequency_hz',800),res=x.at('resonance',.4),sense=x.at('sensitivity_pct',.5),mode=Math.round(x.value('filter_mode',0)),down=Math.round(x.value('polarity',0))===1,lfo=x.at('depth_pct',0),rate=x.value('rate_hz',1),hit=Math.exp(-((t*.9)%1)*4),move=(down?-1:1)*sense*.28*hit+lfo*.12*Math.sin(t*rate*TAU*.5),base=logHz(hz,w)/w,shape=at=>curve(w,3,(px,part)=>{const gap=(part-at)*9,peak=(.18+.62*res)*Math.exp(-gap*gap*(1.4+4*res)),body=mode===1?.52*Math.exp(-gap*gap*.5):mode===2?.52/(1+Math.exp(-gap*2.6)):.52/(1+Math.exp(gap*2.6));return h-14-clamp(body+peak)*(h-30);});
  const now=shape(clamp(base+move)),open=shape(clamp(base+(down?-1:1)*sense*.28));return`${hzMarks(w,h)}${line(open,'line ghost')}${area([[0,h-14],...now,[w,h-14]])}${line(now,'line strong')}${dot(base*w,h-20-(.35+.5*res)*(h-34),6)}`;
 },
 /** Delay: repeats on a beat grid, each a little quieter and duller. */
 taps(x,{w,h,t}){
  const gap=.05+.2*x.at('time_ms',.4),keep=x.at('feedback_pct',.4),mix=x.at('mix_pct',.4),tone=x.at('tone_hz',.7),floor=h-14,count=Math.min(24,Math.floor(.94/gap)),head=(t*.35)%1.15;let out='';
  for(let i=0;i<=count;i++){const level=i?mix**.4*keep**(i-1)*.86:1,px=10+i*gap*(w-24)/.94*.94,near=Math.exp(-(((head-i*gap)*9)**2));if(level<.012)break;out+=`<rect class="bar${i?'':' dry'}" style="opacity:${n(100*clamp((i?.42+.4*tone:.9)+near*.4))/100}" x="${n(px)}" y="${n(floor-level*(h-34))}" width="${i?7:5}" height="${n(level*(h-34))}" rx="${n(3.5*(1-tone))}"/>`;}
  return`${mesh(w,h,8,1)}${out}<path class="line thin" d="M0 ${floor}H${w}"/>`;
 },
 /** Echo: rings that travel out from the sound. */
 rings(x,{w,h,t}){
  const time=x.at('delay_sec',.4),keep=x.at('decay_pct',.5),level=x.at('level_pct',.6),cx=w/2,cy=h/2,gap=14+44*time,shift=(t*.55%1)*gap;let out='';for(let i=0;i<12;i++){const r=i*gap+shift,strength=level*(.25+.75*keep)**(r/gap);if(r>w*.62)break;out+=`<ellipse class="ring" style="opacity:${n(100*clamp(strength))/100}" cx="${cx}" cy="${cy}" rx="${n(r)}" ry="${n(r*.5)}"/>`;}return`${out}${dot(cx,cy,7,'core')}`;
 },
 /** Two delay lines: left above, right below the middle. */
 pingpong(x,{w,h}){
  const left=.04+.24*x.at('time_ms',.4),right=.04+.24*x.at('right_time_ms',.5),keep=x.at('feedback_pct',.4),wet=x.at('wet_pct',.5),dry=x.at('dry_pct',1),swap=x.value('ping_pong',0)>=.5,mid=h/2,row=(gap,up)=>{let out='';for(let i=1;i<22;i++){const level=wet**.5*keep**(i-1),px=12+i*gap*(w-24);if(level<.015||px>w-6)break;const above=swap&&i%2===0?!up:up;out+=`<rect class="bar${up?'':' hot'}" x="${n(px)}" y="${n(above?mid-level*(mid-14):mid)}" width="6" height="${n(level*(mid-14))}" rx="2"/>`;}return out;};
  return`${mesh(w,h,8,1)}<rect class="bar dry" x="9" y="${n(mid-dry*(mid-14))}" width="5" height="${n(2*dry*(mid-14))}"/>${row(left,true)}${row(right,false)}<path class="line thin" d="M0 ${mid}H${w}"/>${text(20,13,'L')}${text(20,h-6,'R')}`;
 },
 /** Reverse delay: swells that run backwards into the beat. */
 backwards(x,{w,h,t}){
  const every=.12+.38*x.at('interval_sec',.4),mix=x.at('mix_pct',.5),floor=h-14,head=(t*.3)%1;let out='';for(let from=0;from<1;from+=every){const end=Math.min(1,from+every),points=[[from*w,floor]];for(let i=0;i<=26;i++){const part=i/26;if(from+part*every>1)break;points.push([(from+part*every)*w,floor-(Math.exp((part-1)*3.4)*(.9+.1*Math.sin(part*60)))*(h-34)*(.2+.8*mix)]);}points.push([end*w,floor]);out+=area(points,head>=from&&head<end?'area hot':'area')+line(points.slice(1,-1),'line');}
  return`${out}<path class="line thin" d="M0 ${floor}H${w}"/><path class="limit" d="M${n(head*w)} 4V${floor}"/><path class="line ghost" d="M${w-14} 12h-26m7 -6l-7 6l7 6"/>`;
 },
 /** Pitch: a wheel of semitones with the interval as an arc. */
 wheel(x,{w,h}){
  const semis=x.value('semitones',0),cents=x.value('cents',0),cx=w/2,cy=h*1.02,r=h*.9,shift=semis+cents/100,angle=value=>value/24*Math.PI*.46,point=(value,radius)=>[cx+Math.sin(angle(value))*radius,cy-Math.cos(angle(value))*radius];let ticks='',names='';for(let i=-24;i<=24;i++){ticks+=path([point(i,r*(i%12?i%6?.93:.9:.85)),point(i,r)]);if(i%12===0)names+=text(...point(i,r*.76),i>0?`+${i}`:i,'tag mid');}
  const sweep=Array.from({length:41},(_,i)=>point(shift*i/40,r*.6));return`<path class="scale" d="${ticks}"/>${names}<path class="arc" d="${path(sweep)}"/><path class="needle" d="${path([point(shift,r*.24),point(shift,r*.98)])}"/>${text(cx,h-10,`${shift>0?'+':''}${Number(shift.toFixed(2))} st`,'tag big mid')}`;
 },
 /** Harmony: every added voice as a line above or below the sung one, as bright as it is loud. */
 choir(x,{w,h,t}){
  const voices=[['double_octave_down_pct',-24],['octave_down_pct',-12],['fifth_down_pct',-7],['fourth_down_pct',-5],['third_down_pct',-4],['third_up_pct',4],['fourth_up_pct',5],['fifth_up_pct',7],['octave_up_pct',12]].filter(([id])=>x.has(id)),y=(value,part)=>h/2-value*(h*.42/13)*(Math.abs(value)>12?.55:1)-(Math.sin(part*9+t*.8)*4+Math.sin(part*21)*2),lead=x.at('dry_pct',1),named=new Map();let last=Infinity;for(const [,value]of voices){last=Math.min(last-10,y(value,1)+3);named.set(value,last);}const low=Math.min(h-4-Math.max(...named.values()),0);
  return`${voices.map(([id,value])=>{const level=x.at(id,0);return line(curve(w-44,5,(px,part)=>y(value,part)),level?'line voice':'line ghost',`style="opacity:${n(100*(.14+.86*level))/100};stroke-width:${n(1+3*level)}"`)+text(w-34,named.get(value)+low,`${value>0?'+':''}${value}`);}).join('')}${line(curve(w-44,5,(px,part)=>y(0,part)),'line strong',`style="opacity:${n(100*(.25+.75*lead))/100}"`)}`;
 },
 /** Vocoder: a face made of the bands that the voice opens; the carrier wave below it. */
 robot(x,{w,h,t}){
  const pitch=x.at('carrier_hz',.3),pulse=x.value('shape',0)>=.5,slow=x.at('release_ms',.3),air=x.at('sibilance_pct',.3),mix=x.at('mix_pct',1),count=16,step=w/count,floor=h*.66;let out='';
  for(let i=0;i<count;i++){const high=i>12,talk=.5+.5*Math.sin(t*(5.2-3.6*slow)+i*1.7+Math.sin(t*1.3+i)*2),level=(high?air:.95-.035*i)*(.18+.82*talk)*(.25+.75*mix);out+=`<rect class="bar${high?' hot':''}" x="${n(i*step+2)}" y="${n(floor-level*(floor-10))}" width="${n(step-4)}" height="${n(level*(floor-10))}" rx="2"/>`;}
  const cycles=4+pitch*22,wave=curve(w,2,(px,part)=>{const at=(part*cycles)%1;return h*.85-(pulse?(at<.5?1:-1):1-2*at)*h*.1;});return`${out}<path class="line thin" d="M0 ${n(floor)}H${w}"/>${line(wave,'line strong')}`;
 },
 /** Wah: the pedal that rocks, and the peak it moves. */
 pedal(x,{w,h,t}){
  const rate=x.value('rate_hz',1.5),depth=x.at('depth_pct',.6),sharp=x.at('resonance',.4),rest=x.at('offset_pct',.3),mix=x.at('mix_pct',1),now=clamp(rest+(.5+.5*Math.sin(t*rate*TAU*.6))*depth*(1-rest*.6)),tilt=-20+34*now,cx=w*.24,cy=h*.62,from=w*.48,span=w-from-6,peak=.12+.72*now,points=curve(span,3,(px,part)=>h-16-clamp((.16+.76*Math.exp(-(((part-peak)*(5+13*sharp))**2)))*(.3+.7*mix))*(h-34)).map(([px,py])=>[px+from,py]);
  return`<path class="base" d="M${n(cx-70)} ${n(h-10)}h140l-12 -22h-116z"/><g transform="rotate(${n(tilt)} ${n(cx)} ${n(cy)})"><rect class="tread" x="${n(cx-72)}" y="${n(cy-13)}" width="144" height="20" rx="5"/><path class="line thin" d="${Array.from({length:9},(_,i)=>`M${n(cx-56+i*14)} ${n(cy-10)}v14`).join('')}"/></g>${area([[from,h-16],...points,[w-6,h-16]])}${line(points,'line strong')}<path class="line thin" d="M${n(from)} ${h-16}H${w-6}"/>`;
 },
 /** Fades: the start or the end of a sound under a straight line, as long as the setting says. */
 fadein(x,{w,h}){return fade(x,w,h,false);},
 fadeout(x,{w,h}){return fade(x,w,h,true);},
 /** Normalize: the loudest peak is lifted to the line. */
 peaks(x,{w,h}){
  const goal=.12+.88*10**(x.value('target_db',-1)/20),middle=x.value('remove_dc',1)>=.5,mid=h/2,step=w/HITS.length,off=middle?0:h*.07,row=(gain,cls,move)=>`<path class="hits wide ${cls}" d="${HITS.map((level,i)=>`M${n((i+.5)*step)} ${n(mid-move-level*gain*mid*.94)}V${n(mid-move+level*gain*mid*.94)}`).join('')}"/>`;
  return`${row(goal,'',off)}${row(.38,'hot',off)}<path class="limit" d="M0 ${n(mid-goal*mid*.94)}H${w}M0 ${n(mid+goal*mid*.94)}H${w}"/><path class="line thin" d="M0 ${n(mid)}H${w}"/>${dot(w-14,mid-goal*mid*.94,6)}`;
 },
 /** Reverse: the sound and its mirror image. */
 mirror(x,{w,h}){
  const back=x.value('enabled',1)>=.5,mid=h/2,step=w/HITS.length,list=back?[...HITS].reverse():HITS,row=(levels,cls,scale)=>`<path class="hits wide ${cls}" d="${levels.map((level,i)=>`M${n((i+.5)*step)} ${n(mid-level*mid*scale)}V${n(mid+level*mid*scale)}`).join('')}"/>`,ax=back?w*.5-30:w*.5+30,way=back?1:-1;
  return`${back?row(HITS,'ghost',.9):''}${row(list,'',.9)}<path class="line strong" d="M${n(ax+60*way)} 14H${n(ax)}m${10*way} -7l${-10*way} 7l${10*way} 7"/>`;
 },
 /** Equaliser: every band with its own handle, and their sum. */
 eq(x,{w,h}){
  const bands=x.curve(),y=gain=>h/2-gain/30*(h/2-14),one=(band,part)=>bandCurve(band,(part-logHz(band.hz,w)/w)*Math.log(1000)),points=curve(w,3,(px,part)=>clamp(y(bands.reduce((sum,band)=>sum+(band.on?one(band,part):0),0)),2,h-2));
  return`${hzMarks(w,h)}${mesh(w,h,1,6)}<path class="line thin" d="M0 ${h/2}H${w}"/>${bands.map((band,i)=>band.on?`<g class="b${i%8}">${area([[0,h/2],...curve(w,4,(px,part)=>clamp(y(one(band,part)),2,h-2)),[w,h/2]],'area soft')}</g>`:'').join('')}${line(points,'line strong')}${bands.map((band,i)=>`<g class="b${i%8} handle${band.on?'':' off'}">${dot(logHz(band.hz,w),clamp(y(band.gain),10,h-10),9)}${text(logHz(band.hz,w),clamp(y(band.gain),10,h-10)+3.5,i+1,'tag mid in')}</g>`).join('')}`;
 },
 /** One big level. */
 level(x,{w,h}){const at=x.at('gain_db',.5),count=44;return Array.from({length:count},(_,i)=>{const part=i/(count-1),on=part<=at;return`<rect class="bar${on?part>.78?' hot':'':' off'}" x="${n(i*w/count)}" y="${n(h-10-(.2+.8*part)*(h-22))}" width="${n(w/count-2)}" height="${n((.2+.8*part)*(h-22))}" rx="1"/>`;}).join('');},
 /** Graphic EQ: a curve through the faders. */
 hills(x,{w,h}){
  const bands=x.bands();if(!bands.length)return mesh(w,h,8,4);const at=bands.map((band,i)=>[(i+.5)*w/bands.length,h/2-(band.at-.5)*(h-24)]),points=curve(w,3,px=>{let sum=0,weight=0;for(const [bx,by]of at){const near=Math.exp(-(((px-bx)/(w/bands.length)*1.15)**2));sum+=near*by;weight+=near;}return weight?(sum+.02*h/2)/(weight+.02):h/2;});return`${mesh(w,h,bands.length,4)}<path class="line thin" d="M0 ${h/2}H${w}"/>${area([[0,h/2],...points,[w,h/2]])}${line(points,'line strong')}${at.map(([px,py])=>dot(px,py,4)).join('')}`;
 },
 /** Multiband: one column per frequency range, held down to its threshold. */
 columns(x,{w,h,t}){
  const bands=x.ranges();return bands.map((band,i)=>{const left=band.from*w,right=band.to*w,wide=right-left-4,line=h-14-band.threshold*(h-30),loud=clamp(.62+.3*Math.sin(t*2.2+i*1.9)*.5+.18-i*.05),top=h-14-loud*(h-30),held=Math.max(0,line-top)*(1-1/Math.max(1,band.ratio));return`<rect class="well" x="${n(left+2)}" width="${n(wide)}" height="${h-14}" rx="3"/><rect class="bar b${i%4}" x="${n(left+6)}" y="${n(top+held)}" width="${n(wide-8)}" height="${n(h-14-top-held)}" rx="2"/><rect class="bar hot held" x="${n(left+6)}" y="${n(top)}" width="${n(wide-8)}" height="${n(held)}"/><path class="limit" d="M${n(left+3)} ${n(line)}H${n(right-3)}"/>${text(left+8,h-3,band.name)}`;}).join('');
 }
};
export const NOTE_NAMES=['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
/** The pictures that move by themselves. */
export const MOVING=new Set(['room','needle','sparkle','notches','speaker','tubes','voices','ribbon','sweep','sway','duck','mouth','taps','rings','backwards','choir','columns','robot','pedal']);
