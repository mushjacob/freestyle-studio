/** The window of one of Freestyle's own effects: its plate, its moving picture, and knobs, faders, lists and switches.
 *
 * fx-faces.js says what sits where, fx-art.js draws the picture. Everything answers at once: `live` is called while a control
 * turns, `commit` once when it is let go. The caller sends the values and keeps the Undo steps; nothing here waits or locks. */
import {ARTS,MOVING} from './fx-art.js';
import {restingTurn} from './knob-turns.js';
import {FACES,SHAPES,SECTIONS,placeControls,partsOf,reader,turnOf,valueAt,middleOf,restingHz,isChoice,isSwitch,shortValue,tunerWords,tunerIndex,tunerText,bandName} from './fx-faces.js';
const esc=text=>String(text??'').replace(/[&<>"']/g,char=>`&#${char.charCodeAt(0)};`),clamp=(value,min=0,max=1)=>Math.max(min,Math.min(max,value));
const TRAVEL=220,SWEEP=135,WHEEL_REST_MS=260,FRAME_MS=33;
const polar=(turn,r)=>{const angle=(-SWEEP+2*SWEEP*turn)*Math.PI/180;return[50+Math.sin(angle)*r,50-Math.cos(angle)*r].map(value=>value.toFixed(2)).join(' ');};
/** A ring between two turns of a knob. */
export const ringPath=(from,to,r=44)=>{const [a,b]=from<to?[from,to]:[to,from];return b-a<.002?'':`M${polar(a,r)}A${r} ${r} 0 ${(b-a)*2*SWEEP>180?1:0} 1 ${polar(b,r)}`;};
const RING=ringPath(0,1),TICKS=Array.from({length:11},(_,i)=>`M${polar(i/10,47)}L${polar(i/10,i%5?50:52)}`).join('');

/** The choices of a pick-one setting: [{value,label}]. */
export function choicesOf(item,stops=null){
 const words=item.control.form==='physical'?null:tunerWords(item.id);if(words)return words.map((label,i)=>({label,value:i/(words.length-1)}));
 const named=(item.choices||[]).filter(choice=>choice&&Number.isFinite(Number(choice.value))&&choice.label!=null);if(named.length>1)return named.map(choice=>({label:String(choice.label),value:Number(choice.value)}));
 if(stops)return stops.filter(value=>value>=item.control.min&&value<=item.control.max).map(value=>({label:String(value),value}));
 if(!isChoice(item.control))return null;const {min,max}=item.control;return Array.from({length:Math.round(max-min)+1},(_,i)=>({label:String(min+i+(min===0&&max>1?1:0)),value:min+i}));
}
/** The text under a control. */
export const wordsOf=(item,value)=>item.control.form==='physical'?shortValue(item.control,value):tunerText(item.id,value)??shortValue(item.control,value);

/**
 * host     element the window is drawn in
 * type     the effect's type id
 * items    () => [{id,name,control:{form,min,max,step,unit,value},choices,reset}]
 * read     item => value on screen when nobody holds the control
 * live     (item,value) while it turns · commit([{item,value}]) when it is let go: what one gesture turned is one change
 * menu     (event,item) right click
 */
export function mountEffectFace({host,type,items,read,live=()=>{},commit=()=>{},menu=()=>{},frame=globalThis.requestAnimationFrame?.bind(globalThis),now=()=>performance.now()}){
 const doc=host.ownerDocument,view=doc.defaultView,held=new Map(),controls=[],pictures=[],still=!!view?.matchMedia?.('(prefers-reduced-motion: reduce)').matches,opened=now();
 let signature='',section=null,band=0,closed=false,ticking=false,last=0,list=[];const steps=new Map();
 const root=doc.createElement('div');root.className='fx-face';host.append(root);
 const value=item=>{const own=held.get(item.id);return own!==undefined?own:read(itemOf(item.id)||item);/* its values of now: the picture was made with those of then */},itemOf=id=>list.find(item=>item.id===id);
 const turn=(item,next)=>{held.set(item.id,next);live(item,next);repaint();};
 const letGo=(...items)=>{const changes=[];for(const item of items){const next=held.get(item.id);steps.get(item.id)?.stop();steps.delete(item.id);if(next===undefined)continue;held.delete(item.id);changes.push({item,value:next});}if(changes.length){commit(changes);repaint();}};
 const setAll=pairs=>{for(const [item,next]of pairs)held.set(item.id,next);repaint();letGo(...pairs.map(([item])=>item));},set=(item,next)=>setAll([[item,next]]),settle=()=>{for(const step of [...steps.values()])step.end();},reset=item=>{if(Number.isFinite(item.reset))set(item,clamp(item.reset,item.control.min,item.control.max));};
 /** Small steps from the wheel or the keys belong together until the hand rests. */
 const nudge=(item,delta)=>{const step=isChoice(item.control)||tunerWords(item.id)?1/Math.max(1,(tunerWords(item.id)?.length??item.control.max-item.control.min+1)-1):Math.abs(delta)<.005?.0025:.01,from=turnOf(item.control,value(item));let next=valueAt(item.control,from+Math.sign(delta)*step);
  if(next===value(item)&&Number(item.control.step)>0)next=clamp(next+Math.sign(delta)*item.control.step,item.control.min,item.control.max);turn(item,next);if(!steps.has(item.id))steps.set(item.id,restingTurn(()=>letGo(item),WHEEL_REST_MS));steps.get(item.id).step();};
 // ── one control
 function listen(element,item,{travel=TRAVEL,length=null}={}){
  element.addEventListener('pointerdown',event=>{
   if(event.button!==0)return;event.preventDefault();settle();element.focus?.({preventScroll:true});const now=itemOf(item.id)||item;if(event.altKey)return reset(now);
   element.setPointerCapture?.(event.pointerId);root.classList.add('fx-holding');element.classList.add('held');let at=turnOf(now.control,value(now)),y=event.clientY;const reach=()=>length?Math.max(40,length()):travel;
   const move=next=>{const fine=next.shiftKey||next.ctrlKey||next.metaKey?.12:1;at=clamp(at+(y-next.clientY)/reach()*fine);y=next.clientY;const to=valueAt(now.control,at);if(to!==value(now)||held.has(now.id))turn(now,to);};
   const end=()=>{element.removeEventListener('pointermove',move);element.removeEventListener('pointerup',end);element.removeEventListener('pointercancel',end);element.removeEventListener('lostpointercapture',end);root.classList.remove('fx-holding');element.classList.remove('held');letGo(now);};
   element.addEventListener('pointermove',move);element.addEventListener('pointerup',end);element.addEventListener('pointercancel',end);element.addEventListener('lostpointercapture',end);
  });
  element.addEventListener('dblclick',event=>{event.preventDefault();reset(itemOf(item.id)||item);});
  element.addEventListener('wheel',event=>{event.preventDefault();const delta=-(event.deltaY||event.deltaX);if(delta)nudge(itemOf(item.id)||item,delta*(event.shiftKey?.001:1));},{passive:false});
  element.addEventListener('keydown',event=>{
   const now=itemOf(item.id)||item,step={ArrowUp:1,ArrowRight:1,ArrowDown:-1,ArrowLeft:-1}[event.key];
   if(step){event.preventDefault();event.stopPropagation();nudge(now,step*(event.shiftKey?.001:1));}
   else if(event.key==='PageUp'||event.key==='PageDown'){event.preventDefault();event.stopPropagation();turn(now,valueAt(now.control,turnOf(now.control,value(now))+(event.key==='PageUp'?.1:-.1)));letGo(now);}
   else if(event.key==='Home'||event.key==='End'){event.preventDefault();event.stopPropagation();set(now,event.key==='Home'?now.control.min:now.control.max);}
  });
 }
 function cell(item,label,size){
  const box=doc.createElement('div');box.className=`fx-cell fx-${size}`;box.dataset.fx=item.id;box.title=item.name;box.addEventListener('contextmenu',event=>{event.preventDefault();event.stopPropagation();menu(event,itemOf(item.id)||item);});
  const stops=face?.stops?.[item.id],choices=size==='w'?null:'db'.includes(size)?choicesOf(item,stops):null,name=`<span class="fx-name">${esc(label)}</span>`;
  if(size==='w'){box.innerHTML=`<button type="button" class="fx-switch" aria-label="${esc(item.name)}"><i></i></button>${name}`;const button=box.querySelector('button');button.addEventListener('click',()=>{const now=itemOf(item.id)||item;set(now,value(now)>=.5?now.control.min:now.control.max);});controls.push(()=>{const on=value(itemOf(item.id)||item)>=.5;button.setAttribute('aria-pressed',String(on));});return box;}
  if(choices){
   const same=choice=>{const now=itemOf(item.id)||item,at=value(now);return now.control.form==='physical'||!tunerWords(item.id)?Math.abs(choice.value-at)<1e-6:tunerIndex(item.id,at)===choices.indexOf(choice);};
   if(size==='b'){box.innerHTML=`${name}<span class="fx-buttons" role="group" aria-label="${esc(item.name)}">${choices.map((choice,i)=>`<button type="button" data-at="${i}">${esc(choice.label)}</button>`).join('')}</span>`;const buttons=[...box.querySelectorAll('button')];buttons.forEach((button,i)=>button.addEventListener('click',()=>set(itemOf(item.id)||item,choices[i].value)));controls.push(()=>buttons.forEach((button,i)=>button.setAttribute('aria-pressed',String(same(choices[i])))));}
   else{box.innerHTML=`${name}<select aria-label="${esc(item.name)}">${choices.map((choice,i)=>`<option value="${i}">${esc(choice.label)}</option>`).join('')}</select>`;const select=box.querySelector('select');select.addEventListener('change',()=>set(itemOf(item.id)||item,choices[Number(select.value)].value));controls.push(()=>{const at=choices.findIndex(same);if(select.value!==String(at))select.value=String(at);});}
   return box;
  }
  const fader=size==='f',part=doc.createElement('div');part.className=fader?'fx-fader':'fx-knob';part.tabIndex=0;part.setAttribute('role','slider');part.setAttribute('aria-label',item.name);if(fader)part.setAttribute('aria-orientation','vertical');
  part.innerHTML=fader?'<i class="fx-slot"></i><i class="fx-fill"></i><i class="fx-grip"></i>':`<svg viewBox="0 0 100 100" aria-hidden="true"><path class="ticks" d="${TICKS}"/><path class="ring" d="${RING}"/><path class="ring on"/></svg><i class="fx-cap"><i></i></i>`;
  box.append(part);box.insertAdjacentHTML('beforeend',`${name}<output class="fx-value"></output>`);listen(part,item,fader?{length:()=>part.clientHeight-14}:{});
  const arc=part.querySelector('.ring.on'),output=box.querySelector('output');
  controls.push(()=>{const now=itemOf(item.id)||item,at=value(now),pos=turnOf(now.control,at),middle=middleOf(now.control),text=wordsOf(now,at);
   part.setAttribute('aria-valuemin',String(now.control.min));part.setAttribute('aria-valuemax',String(now.control.max));part.setAttribute('aria-valuenow',String(Number(Number(at).toFixed(4))));part.setAttribute('aria-valuetext',text);if(output.textContent!==text)output.textContent=text;
   part.style.setProperty('--turn',pos.toFixed(4));part.style.setProperty('--from',Math.min(pos,middle).toFixed(4));part.style.setProperty('--size',Math.abs(pos-middle).toFixed(4));if(arc)arc.setAttribute('d',ringPath(middle,pos));});
  return box;
 }
 const rowsOf=rows=>rows.map(row=>{const line=doc.createElement('div');line.className='fx-row';for(const one of row)line.append(cell(one.item,one.label,one.size));return line;});
 // ── the picture
 let face=null;
 function picture(spec,x,{drag=null,keys=null,grips=null}={}){
  const [name,w,h]=spec,box=doc.createElementNS('http://www.w3.org/2000/svg','svg');box.setAttribute('class',`fx-art fx-art-${name}`);box.setAttribute('viewBox',`0 0 ${w} ${h}`);box.setAttribute('aria-hidden','true');box.style.aspectRatio=`${w} / ${h}`;box.style.width=`${w}px`;
  const drawing=doc.createElementNS(box.namespaceURI,'g'),hint=text=>{const title=doc.createElementNS(box.namespaceURI,'title');title.textContent=text;box.prepend(title);};box.append(drawing);
  let shown='';const paint=()=>{const next=ARTS[name](x,{w,h,t:still?1.4:(now()-opened)/1000});if(next!==shown){shown=next;drawing.innerHTML=next;}};pictures.push({paint,moving:MOVING.has(name)});
  const place=event=>{const rect=box.getBoundingClientRect();return[clamp((event.clientX-rect.left)/rect.width),clamp((event.clientY-rect.top)/rect.height)];};
  const hold=(event,move,end)=>{event.preventDefault();settle();box.setPointerCapture?.(event.pointerId);root.classList.add('fx-holding');const done=()=>{box.removeEventListener('pointermove',move);box.removeEventListener('pointerup',done);box.removeEventListener('pointercancel',done);root.classList.remove('fx-holding');end();};box.addEventListener('pointermove',move);box.addEventListener('pointerup',done);box.addEventListener('pointercancel',done);};
  if(keys){box.classList.add('fx-keys');box.addEventListener('pointerdown',event=>{const item=itemOf(keys);if(event.button!==0||!item)return;set(item,(11-Math.min(11,Math.floor(place(event)[1]*12)))/11);});}
  else if(grips)grips(box,place,hold,hint);
  else if(drag){const x=itemOf(drag.x),y=itemOf(drag.y);if(x||y){box.classList.add('fx-draggable');hint([x&&`left and right: ${x.name}`,y&&`up and down: ${y.name}`].filter(Boolean).join(', '));
   box.addEventListener('pointerdown',event=>{if(event.button!==0)return;const parts=[[x,'x'],[y,'y']].filter(([item])=>item).map(([item,axis])=>({item:itemOf(item.id)||item,axis}));for(const part of parts)part.at=turnOf(part.item.control,value(part.item));let from=place(event);
    hold(event,next=>{const to=place(next),fine=next.shiftKey?.12:1;for(const part of parts){const delta=part.axis==='x'?(to[0]-from[0])*(drag.left?-1:1):(from[1]-to[1])*(drag.down?-1:1);if(!delta)continue;part.at=clamp(part.at+delta*fine);turn(part.item,valueAt(part.item.control,part.at));}from=to;},()=>letGo(...parts.map(part=>part.item)));});}}
  return box;
 }
 const pickBand=index=>{if(band===index)return;band=index;for(const part of root.querySelectorAll('[data-band]'))part.classList.toggle('selected',Number(part.dataset.band)===band);};
 /** A band is switched on where it is drawn. */
 const powerBand=(bands,index)=>{const now=name=>{const item=bands[index].fields.get(name);return item&&(itemOf(item.id)||item);},power=now('enabled'),hz=now('frequency_hz'),rest=restingHz(bands[index],bands.length,item=>value(itemOf(item.id)||item));if(!power)return;setAll([...rest!==null?[[hz,rest]]:[],[power,value(power)>=.5?power.control.min:power.control.max]]);};
 /** Handles of the equaliser: along for frequency, up for gain, wheel for the width, double click on and off. */
 const eqGrips=bands=>(box,place,hold,hint)=>{
  const field=(index,name)=>{const item=bands[index]?.fields.get(name);return item?itemOf(item.id)||item:null;},rest=index=>restingHz(bands[index],bands.length,item=>value(itemOf(item.id)||item)),spot=index=>{const hz=field(index,'frequency_hz'),gain=field(index,'gain_db');return[Math.log(clamp(rest(index)??value(hz),20,20000)/20)/Math.log(1000),.5-value(gain)/60*.9];};
  const near=event=>{const [x,y]=place(event),rect=box.getBoundingClientRect();let best=0,gap=Infinity;bands.forEach((_,i)=>{const [bx,by]=spot(i),far=Math.hypot((bx-x)*rect.width,(by-y)*rect.height);if(far<gap){gap=far;best=i;}});return best;};
  const pick=pickBand;
  box.classList.add('fx-draggable');hint('Drag a band: left and right for the frequency, up and down for the gain. Wheel: width. Double click: on or off.');
  box.addEventListener('pointerdown',event=>{if(event.button!==0)return;const index=near(event);pick(index);const hz=field(index,'frequency_hz'),gain=field(index,'gain_db'),power=field(index,'enabled');const at=rest(index);let x=turnOf(hz.control,at??value(hz)),y=turnOf(gain.control,value(gain)),from=place(event),moved=false;
   hold(event,next=>{const to=place(next),fine=next.shiftKey?.12:1;if(!moved&&Math.hypot(next.clientX-event.clientX,next.clientY-event.clientY)<3)return;const along=(to[0]-from[0])*fine,up=(from[1]-to[1])*1.11*fine;if(!moved&&power&&value(power)<.5)turn(power,power.control.max);if(along||!moved&&at!==null)turn(hz,valueAt(hz.control,x=clamp(x+along)));if(up)turn(gain,valueAt(gain.control,y=clamp(y+up)));moved=true;from=to;},()=>letGo(...[hz,gain,power].filter(Boolean)));});
  box.addEventListener('dblclick',event=>powerBand(bands,near(event)));
  box.addEventListener('wheel',event=>{const index=near(event),q=field(index,'q');if(!q)return;event.preventDefault();pick(index);nudge(q,-(event.deltaY||event.deltaX)*(event.shiftKey?.001:1));},{passive:false});
 };
 // ── the plate
 function build(){
  controls.length=0;pictures.length=0;const parts=partsOf(type,list);face=FACES[type]||SHAPES[parts.kind];root.className=`fx-face fx-plate-${face.plate} fx-knob-${face.knob}${face.side?' fx-side':''}`;root.dataset.kind=parts.kind;root.replaceChildren();
  const body=doc.createElement('div');body.className='fx-controls';
  if(parts.kind==='face'||parts.kind==='plain'){if(face.art)root.append(picture(face.art,reader(list,value),{drag:face.drag,keys:face.keys}));body.append(...rowsOf(placeControls(face,parts.rest)));}
  else if(parts.kind==='faders'){root.append(picture(face.art,reader(list,value,{faders:parts.faders})));const bank=doc.createElement('div');bank.className='fx-row fx-bank';for(const item of parts.faders)bank.append(cell(item,item.name.replace(/\s*(gain|\(?db\)?)\s*$/i,''),'f'));body.append(bank,...rowsOf(placeControls({},parts.rest)));}
  else if(parts.kind==='bands'||parts.kind==='eq'){
   const eq=parts.kind==='eq';root.append(picture(face.art,reader(list,value,{bands:parts.bands,crossovers:parts.crossovers||[]}),eq?{grips:eqGrips(parts.bands)}:{}));
   const strips=doc.createElement('div');strips.className='fx-row fx-strips';
   parts.bands.forEach((one,i)=>{const strip=doc.createElement('section');strip.className=`fx-strip b${i%8}${eq&&i===band?' selected':''}`;if(eq)strip.dataset.band=String(i);const fields=[...one.fields].map(([key,item])=>({key,item})).filter(field=>!eq||field.key!=='enabled');
    const short=field=>field.item.name.replace(/^band\s*\d+\s*/i,'')||field.key;if(!eq)strip.insertAdjacentHTML('afterbegin',`<h4>${esc(bandName(i,parts.bands.length))}</h4>`);for(const field of fields)strip.append(cell(field.item,short(field),isSwitch(field.item.control)?'w':isChoice(field.item.control)?'d':eq?'l':'s'));strips.append(strip);});
   // An equaliser shows the settings of the band that is picked; the row of numbers picks and switches them.
   if(eq){const chips=doc.createElement('div');chips.className='fx-tabs';parts.bands.forEach((one,i)=>{const chip=doc.createElement('div');chip.className=`fx-tab b${i%8}${i===band?' selected':''}`;chip.dataset.band=String(i);chip.innerHTML=`<button type="button" class="fx-led" aria-label="Band ${i+1} on"></button><button type="button" class="fx-tab-name">${i+1}</button>`;const [led,name]=chip.children,power=one.fields.get('enabled');led.addEventListener('click',()=>{pickBand(i);powerBand(parts.bands,i);});name.addEventListener('click',()=>pickBand(i));if(power){chip.addEventListener('contextmenu',event=>{event.preventDefault();event.stopPropagation();menu(event,itemOf(power.id)||power);});controls.push(()=>led.setAttribute('aria-pressed',String(value(itemOf(power.id)||power)>=.5)));}chips.append(chip);});body.append(chips);}
   body.append(strips,...rowsOf(placeControls({},[...(parts.crossovers||[]),...parts.rest])));
  }else{
   if(!parts.sections.some(one=>one.key===section))section=(parts.sections.find(one=>value(one.power)>=.5)||parts.sections[0]).key;
   const tabs=doc.createElement('div');tabs.className='fx-tabs';tabs.setAttribute('role','tablist');
   for(const one of parts.sections){const tab=doc.createElement('div');tab.className='fx-tab';tab.innerHTML=`<button type="button" class="fx-led" aria-label="${esc(one.label)} on"></button><button type="button" class="fx-tab-name" role="tab">${esc(one.label)}</button>`;const [led,name]=tab.children;led.addEventListener('click',()=>{const power=itemOf(one.power.id)||one.power;set(power,value(power)>=.5?power.control.min:power.control.max);});name.addEventListener('click',()=>{section=one.key;build();paint();});tab.addEventListener('contextmenu',event=>{event.preventDefault();event.stopPropagation();menu(event,itemOf(one.power.id)||one.power);});controls.push(()=>{led.setAttribute('aria-pressed',String(value(itemOf(one.power.id)||one.power)>=.5));name.setAttribute('aria-selected',String(one.key===section));});tabs.append(tab);}
   root.append(tabs);const open=parts.sections.find(one=>one.key===section),shape=SECTIONS[section]||{},prefix=id=>id&&`${section}_${id}`,full=open.items.map(item=>({...item,item:itemOf(prefix(item.id))}));
   if(shape.art)root.append(picture(shape.art,reader(full.map(({id,item})=>({...item,id,full:item})),item=>value(item.full),{as:shape.as||{}}),{drag:shape.drag?{...shape.drag,x:prefix(shape.drag.x),y:prefix(shape.drag.y)}:null}));
   body.append(...rowsOf(placeControls(shape,full.map(({id,item})=>({id,name:item.name.replace(new RegExp(`^${open.label}\\s+`,'i'),''),control:item.control,item}))).map(row=>row.map(one=>({...one,item:one.item.item})))));if(!open.items.length)body.insertAdjacentHTML('beforeend','<p class="fx-note">This part has no settings of its own here.</p>');body.append(...rowsOf(placeControls({},parts.rest)));
  }
  root.append(body);
 }
 function paint(){
  if(closed)return;list=items();const next=JSON.stringify(list.map(item=>[item.id,item.control.min,item.control.max,item.control.form]));if(next!==signature){if(root.classList.contains('fx-holding'))return;signature=next;build();}
  repaint();
 }
 function repaint(){for(const one of controls)one();for(const one of pictures)one.paint();tick();}
 const visible=()=>root.isConnected&&!doc.hidden&&root.offsetParent!==null;
 function tick(){if(ticking||closed||still||!frame||!pictures.some(one=>one.moving))return;ticking=true;frame(function step(at){if(closed||!pictures.some(one=>one.moving)||!root.isConnected){ticking=false;return;}if(visible()&&at-last>=FRAME_MS){last=at;for(const one of pictures)if(one.moving)one.paint();}frame(step);});}
 paint();
 return{element:root,paint,get holding(){return held.size>0;},close(){settle();closed=true;root.remove();}};
}
