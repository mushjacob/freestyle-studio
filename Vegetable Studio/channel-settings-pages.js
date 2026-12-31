/** Channel settings window: the markup of its pages, on a fixed 568 × 464 sheet. No state and no events.
 *
 * Controls carry their name in a data attribute (channel-settings.js); `@` in a name stands for the target or source chosen
 * by the tabs above it. `data-shown="tab:value"` groups show while that tab is chosen. */
import {knobPoint} from './channel-settings.js';

export const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const box=(x,y,w,h)=>`left:${x}px;top:${y}px;width:${w}px;height:${h}px`;
export const SHEET=568,WAVE={width:544,height:110},GRAPH={envelope:{width:273,height:84},lfo:{width:132,height:84}};

const ICONS={
 wave:'<path d="M0 13l4.500-.8L7.500 8.500l2.500 3.500L13 1.500l3 10.500 2.500-3.500 3 3.700L26 13l-4.500.8-3 3.700L16 14l-3 10.500L10 14l-2.500 3.500-3-3.700z" fill="currentColor"/>',
 envelope:'<g fill="none" stroke="currentColor" stroke-width="1.700"><path d="M5.600 19.300L8.900 7M10.700 6.700C12.500 14 16 18.700 19.800 20.800"/><circle cx="9.400" cy="4.400" r="2.500"/><circle cx="5" cy="21.800" r="2.500"/><circle cx="22.100" cy="22.100" r="2.500"/></g>',
 wrench:'<path d="M21.500 7.300l-3.700 3.200-3-2.700 3.300-3.700c-3.200-1-6.700 1.200-6.600 4.900 0 .9.200 1.500.5 2.100L4.300 18.400c-1 1-1.100 2.500-.2 3.400s2.500.9 3.500-.1l7.300-7.900c3.700 1.500 7.700-1.900 6.600-6.500z" fill="none" stroke="currentColor" stroke-width="1.700" stroke-linejoin="round"/>',
 wrenchSolid:'<path d="M21.500 7.300l-3.700 3.200-3-2.700 3.300-3.700c-3.200-1-6.700 1.200-6.600 4.900 0 .9.200 1.500.5 2.100L4.300 18.400c-1 1-1.100 2.500-.2 3.400s2.500.9 3.500-.1l7.300-7.900c3.700 1.500 7.700-1.900 6.600-6.500z" fill="currentColor"/>',
 plug:'<path d="M9 3h8v3h2v8l-3 4v5h-6v-5l-3-4V6h2zM11 6v7M15 6v7" fill="none" stroke="currentColor" stroke-width="1.700" stroke-linejoin="round"/>',
 folder:'<path d="M3.500 6.500h7l2 3h10v12h-19z" fill="none" stroke="currentColor" stroke-width="1.800" stroke-linejoin="round"/>',
 tree:'<path d="M5 2.500h6l1.700 2.500H21v9H5zM13 14v10M13 18.500h5M13 23.500h5" fill="none" stroke="currentColor" stroke-width="1.800" stroke-linejoin="round"/>',
 cross:'<path d="M6 6l14 14M20 6L6 20" stroke="currentColor" stroke-width="2.200" stroke-linecap="round"/>',
 loop:'<g fill="none" stroke="currentColor" stroke-width="2.600"><path d="M8 5.500h7a6 6 0 0 1 6 6v3M18 20.500h-7a6 6 0 0 1-6-6v-3"/></g><path d="M17 13h8l-4 5zM1 13h8L5 8z" fill="currentColor"/>',
 bracket:'<g fill="none" stroke="currentColor" stroke-width="1.700"><path d="M6 7h14M6 7v14h14V7"/><circle cx="6" cy="6" r="2.200"/><circle cx="20" cy="6" r="2.200"/></g>',
 tube:'<path d="M9.500 3.500a3.500 3.500 0 0 1 7 0V17h-7zM9.500 17h7v3.500h-7zM11 20.500V24M15 20.500V24M13 5v8" fill="none" stroke="currentColor" stroke-width="1.700" stroke-linecap="round"/>',
 hand:'<path d="M2.500 7.500 13 10.500l1.500-2.700 7.500 4.700c1.500 2 1.800 4.300 1.500 7l-5.500 2.700-5.500-1.500-1.800-2.200 2.300-1.300-1.700-2.700L3 9.800C1.700 9 1.500 7.300 2.500 7.500z" fill="currentColor"/>',
 sine:'<path d="M2.500 15C5 4 9.500 4 13 13s8 9 10.500-2" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linecap="round"/>',
 triangle:'<path d="M2 15l6-8.500 9.500 13L24 11" fill="none" stroke="currentColor" stroke-width="2.200"/>',
 square:'<path d="M4 20.500V5.500h8.500v15H21v-15" fill="none" stroke="currentColor" stroke-width="2.200"/>',
 off:'<path d="M5 5l16 16M21 5L5 21" stroke="currentColor" stroke-width="2.400"/><circle cx="13" cy="13" r="3" fill="currentColor"/>',
 up:'<path d="M4.500 17.500h17L13 9z" fill="currentColor"/>',
 down:'<path d="M4.500 8.500h17L13 17z" fill="currentColor"/>',
 upDown:'<path d="M7 10.500h12L13 4zM7 15.500h12L13 22z" fill="currentColor"/>',
 upDownTwice:'<path d="M7.500 11.500h11L13 6zM7.500 14.500h11L13 20z" fill="currentColor"/><path d="M4 3h18M4 23h18" stroke="currentColor" stroke-width="2.200"/>',
 random:'<path d="M8.500 8.500a4.500 4.500 0 1 1 6.800 4c-1.700 1-2.300 1.800-2.300 4" fill="none" stroke="currentColor" stroke-width="2.600"/><circle cx="13" cy="21.500" r="1.900" fill="currentColor"/>'
};
export const icon=(name,size=16)=>`<svg class="sw-icon" width="${size}" height="${size}" viewBox="0 0 26 26" aria-hidden="true">${ICONS[name]}</svg>`;
const caption=(text,x,y,style='')=>`<span class="sw-cap ${style}" style="left:${x}px;top:${y}px">${esc(text)}</span>`;
const text=(value,x,y,extra='')=>`<span class="sw-text ${extra}" style="left:${x}px;top:${y}px">${esc(value)}</span>`;
const panel=(x,y,w,h,title,width=0,offset=0)=>`<section class="sw-panel" style="${box(x,y,w,h)}">${title?`<h3 style="width:${width}px;padding-left:${offset||3}px">${esc(title)}</h3>`:''}</section>`;
/** One of a page's own tabs: which target, tracking source or effect list the controls below it show. */
const tab=(set,value,label,content,x,y,w,h,style='sw-tab')=>`<button type="button" role="tab" class="${style}" data-set="${set}" data-value="${value}" aria-label="${esc(label)}" title="${esc(label)}" style="${box(x,y,w,h)}">${content}</button>`;
/** One value of a setting that shows all its values side by side. */
const choice=(name,value,label,content,x,y,w,h,style='sw-tab')=>`<button type="button" role="radio" class="${style}" data-choice="${name}" data-value="${value}" aria-label="${esc(label)}" style="${box(x,y,w,h)}">${content}</button>`;
export const knob=(name,x,y,size,tint,cap,capY,capX=x)=>`<button type="button" class="sw-knob ${tint}" role="slider" data-knob="${name}" aria-orientation="vertical" style="${box(x-size/2,y-size/2,size,size)}"><svg viewBox="-16 -16 32 32" aria-hidden="true"><circle class="sw-groove" r="15"/><circle class="sw-body" r="12.600"/><path class="sw-ring"/><circle class="sw-dot" r="1.050"/></svg></button>${cap?caption(cap,capX,capY):''}`;
/** The filter's big knobs: a metal face, marks around it, and a dot that stops short of the bottom on both sides. */
const bigKnob=(name,x,y,tint,cap,capX,capY)=>`<button type="button" class="sw-knob sw-big ${tint}" role="slider" data-knob="${name}" data-dot="21" aria-orientation="vertical" style="${box(x-32,y-32,64,64)}"><i></i><svg viewBox="-32 -32 64 64" aria-hidden="true"><path class="sw-ticks" d="${Array.from({length:9},(_,index)=>{const turn=.075+index/8*.85,[ax,ay]=knobPoint(turn,28),[bx,by]=knobPoint(turn,32);return`M${ax.toFixed(1)} ${ay.toFixed(1)}L${bx.toFixed(1)} ${by.toFixed(1)}`;}).join('')}"/><circle class="sw-dot" r="1.300"/></svg></button>${caption(cap,capX,capY,'large')}`;
const slider=(name,label,x,y,w,tint)=>`<button type="button" class="sw-slider ${tint}" role="slider" data-knob="${name}" data-travel="${w-18}" aria-orientation="horizontal" style="${box(x,y-10,w,20)}"><i class="line"></i><i class="fill"></i><i class="marks"></i><b></b></button>`;
/** A small light display that counts. */
const lcd=(name,label,x,y,w)=>number(name,label,box(x,y,w,23)).replace('sw-number','sw-number lcd').replace('›<br>‹','');
const button=(action,label,x,y,w,h)=>`<button type="button" class="sw-button word" data-action="${action}" style="${box(x,y,w,h)}">${esc(label)}</button>`;
const led=(name,label,x,y,tint='grey')=>`<button type="button" class="sw-led ${tint}" role="switch" data-led="${name}" aria-label="${esc(label)}" style="${tint==='before'?`right:${SHEET-x-8}px`:`left:${x-8}px`};top:${y-8}px"><i></i><span>${esc(label)}</span></button>`;
const fixedLed=(label,x,y,{on=false,dim=false,why=''})=>`<span class="sw-led fixed red${on?' on':''}${dim?' dim':''}" title="${esc(why)}" style="left:${x-8}px;top:${y-8}px"><i></i><span>${esc(label)}</span></span>`;
const select=(name,label,x,y,w)=>`<button type="button" class="sw-select" data-select="${name}" aria-haspopup="menu" aria-label="${esc(label)}" style="${box(x,y,w,22)}"><span></span><i></i></button>`;
const number=(name,label,style)=>`<button type="button" class="sw-number" role="spinbutton" data-number="${name}" aria-label="${esc(label)}" style="${style}"><span></span><i>›<br>‹</i></button>`;


const FIXED='Freestyle chooses this for every sample';
const samplerPage=()=>`<div class="sw-page" data-page="smp">
 ${panel(12,78,268,35)}${text('File',20,95,'strong')}<span class="sw-file" style="left:45px;top:95px"></span>
 <button type="button" class="sw-button" data-action="load" aria-label="Load a sample from your computer" title="Load a sample from your computer" style="${box(204,84,31,22)}">${icon('folder')}</button><button type="button" class="sw-button" data-action="project" aria-label="Choose a sample of this project" title="Choose a sample of this project" style="${box(236,84,18,22)}">${icon('tree')}</button><button type="button" class="sw-button" data-action="whole" aria-label="Clear the sample settings" title="Clear the sample settings: use the whole sample" style="${box(255,84,18,22)}">${icon('cross',14)}</button>
 ${panel(12,120,268,111,'Content',46)}${fixedLed('Keep on disk',25,157,{why:FIXED})}${fixedLed('Resample',25,177,{on:true,why:FIXED})}${fixedLed('Load regions',153,157,{on:true,dim:true,why:FIXED})}${fixedLed('Load slice markers',153,177,{dim:true,why:FIXED})}
 ${text('Declicking mode',21,208,'strong')}${select('declick','Declicking mode',123,197,147)}
 ${panel(288,78,268,76,'Time stretching',83)}${knob('stretch.pitchCents',312,120,32,'amber','Pitch',142)}${knob('stretch.multiplier',356,120,32,'amber','Mul',142)}${knob('stretch.timeBeats',392,120,32,'amber','Time',142)}${text('Mode',415,111,'strong')}${select('stretch.mode','Stretching mode',455,100,94)}
 ${panel(288,162,268,156,'Precomputed effects',157,49)}${tab('fxTab','tools','Sample tools',icon('wrenchSolid',15),288,162,23,19,'sw-pre')}${tab('fxTab','effects','Effects',icon('tube',15),311,162,23,19,'sw-pre')}
 <div class="sw-group" data-shown="fxTab:tools">${led('removeDc','Remove DC offset',301,198)}${led('normalize','Normalize',301,220)}${led('reverse','Reverse',301,242)}${led('reversePolarity','Reverse polarity',430,198)}${led('fadeStereo','Fade stereo',430,220)}${led('swapStereo','Swap stereo',430,242)}
 ${knob('smpStart',312,283,32,'amber','Smp start',306)}${knob('length',354,283,32,'amber','Length',306)}${knob('fadeIn',408,283,32,'amber','In',306)}${knob('fadeOut',447,283,32,'amber','Out',306)}${knob('crossfade',494,283,32,'amber','Crossfade',306)}${knob('trim',533,283,32,'amber','Trim',306)}</div>
 <div class="sw-group" data-shown="fxTab:effects"><i class="sw-well" style="${box(291,187,44,69)}"></i>${knob('fx.boost',313,207,32,'amber','Boost',231)}${led('fx.clip','Clip',301,247,'grey small')}${knob('fx.eq',355,207,32,'amber','EQ',231)}${knob('fx.ringMix',403,207,32,'amber','RM mix',231)}${knob('fx.ringFreq',443,207,32,'amber','RM freq',231)}
 ${knob('fx.cut',494,207,32,'amber','Cut',231)}${knob('fx.res',533,207,32,'amber','Res',231)}
 <span class="sw-ab" role="radiogroup" aria-label="Reverb type" style="${box(302,271,30,30)}"><i></i>${choice('fx.reverbType','a','Reverb A','A',0,0,30,15,'')}${choice('fx.reverbType','b','Reverb B','B',0,15,30,15,'')}</span>${knob('fx.reverb',355,284,32,'amber','Reverb',308,334)}${knob('fx.stereoDelay',403,284,32,'amber','Stereo delay',308)}${knob('fx.pogo',533,284,32,'amber','Pogo',308)}</div>
 ${panel(12,239,268,79,'Playback',50)}${knob('startOffset',45,284,32,'amber','Start offset',307)}${knob('loop.start',98,284,32,'amber','Start',307)}${knob('loop.end',140,284,32,'amber','End',307)}<span class="sw-loop" style="left:114px;top:302px">${icon('loop',10)}</span>${led('loop.enabled','Use loop points',185,273)}${led('loop.pingPong','Ping pong loop',185,293)}
 <div class="sw-wave" role="button" tabindex="0" aria-label="Play the sample" title="Click to play. Scroll to zoom, or drop an audio file here." style="${box(12,326,WAVE.width,WAVE.height)}"><svg viewBox="0 0 ${WAVE.width} ${WAVE.height}" preserveAspectRatio="none" aria-hidden="true"><g class="sw-grid"></g><path class="sw-peak"/><path class="sw-mean"/></svg><div class="sw-marks"></div><i class="sw-cursor" hidden></i><b>Sampler</b><em></em><span>32${icon('bracket',13)}</span></div>
 <div class="sw-strip" style="${box(12,437,WAVE.width,16)}"><button type="button" data-scroll="-1" aria-label="Scroll left">‹</button><div><svg viewBox="0 0 ${WAVE.width} 16" preserveAspectRatio="none" aria-hidden="true"><path/></svg><i></i></div><button type="button" data-scroll="1" aria-label="Scroll right">›</button></div>
</div>`;
/** Envelope and LFO of one target, and the filter. */
const envelopePage=()=>`<div class="sw-page" data-page="env">
 <div class="sw-targets" role="tablist">${[['pan','Panning'],['volume','Volume'],['modX','Mod X'],['modY','Mod Y'],['pitch','Pitch']].map(([key,label])=>`<button type="button" role="tab" data-set="target" data-value="${key}">${label}</button>`).join('')}</div>
 <div class="sw-group" data-shown="target:volume,modX,modY,pitch">${panel(12,112,286,197,'Envelope',69,20)}${led('env.@.enabled','Envelope',22,122,'lone')}<button type="button" class="sw-arrow" data-action="presets" aria-label="Envelope presets" title="Envelope presets" style="${box(278,120,12,12)}"></button>
 <svg class="sw-graph" data-graph="envelope" viewBox="0 0 ${GRAPH.envelope.width} ${GRAPH.envelope.height}" style="${box(19,139,GRAPH.envelope.width,GRAPH.envelope.height)}" aria-hidden="true"><path/><g></g></svg>
 ${[['delaySec','Delay'],['attackSec','Att'],['holdSec','Hold'],['decaySec','Dec'],['sustain','Sus'],['releaseSec','Rel']].map(([name,label],index)=>knob(`env.@.${name}`,34+index*34,243,29,'green',label,264)).join('')}<div class="sw-group" data-shown="target:modX,modY,pitch">${knob('env.@.amount',238,243,29,'green','Amt',264)}</div>
 ${knob('env.@.attackTension',68,281,22,'green bare','',0)}${caption('Tension',102,281,'wide')}${knob('env.@.decayTension',136,281,22,'green bare','',0)}${caption('Tension',170,281,'wide')}${knob('env.@.releaseTension',204,281,22,'green bare','',0)}${led('env.@.tempoSync','Tempo',285,291,'before')}</div>
 ${panel(305,112,145,197,'LFO',26,74)}${choice('lfo.@.shape','sine','Sine',icon('sine',15),306,113,23,18)}${choice('lfo.@.shape','triangle','Triangle',icon('triangle',15),329,113,23,18)}${choice('lfo.@.shape','square','Square',icon('square',15),352,113,23,18)}
 <svg class="sw-graph" data-graph="lfo" viewBox="0 0 ${GRAPH.lfo.width} ${GRAPH.lfo.height}" style="${box(312,139,GRAPH.lfo.width,GRAPH.lfo.height)}" aria-hidden="true"><path/></svg>
 ${knob('lfo.@.delaySec',326,243,29,'green','Delay',264)}${knob('lfo.@.attackSec',360,243,29,'green','Att',264)}${knob('lfo.@.amount',394,243,29,'green','Amt',264)}${knob('lfo.@.periodSec',428,243,29,'green','Speed',264)}${led('lfo.@.tempoSync','Tempo',381,291,'before')}${led('lfo.@.global','Global',437,291,'before')}
 ${panel(457,112,99,197,'Filter',32)}${bigKnob('filter.modX',494,169,'lime','Mod X',520,130)}${bigKnob('filter.modY',521,235,'gold','Mod Y',480,264)}${select('filter.type','Filter type',463,281,88)}
</div>`;
const miscPage=()=>`<div class="sw-page" data-page="misc">
 ${panel(12,78,178,102,'Levels adjustment',97)}${[['pan','Pan','violet'],['volume','Vol','blue'],['modX','Mod X','lime'],['modY','Mod Y','gold']].map(([name,label,tint],index)=>knob(`levels.${name}`,38+index*42,124,37,tint,label,153).replace('sw-cap "','sw-cap large"')).join('')}
 ${panel(196,78,122,102,'Polyphony',57)}${text('Max',205,119)}${lcd('poly.max','Maximum polyphony',231,108,30)}${knob('poly.slideBeats',296,120,29,'amber','Slide',141)}${led('poly.porta','Porta',210,162)}${led('poly.mono','Mono',266,162)}
 ${panel(324,78,112,102,'Time',28)}${knob('time.gateBeats',346,120,29,'amber','Gate',141)}${knob('time.shift',380,120,29,'amber','Shift',141)}${knob('time.swing',414,120,29,'amber','Swing',141)}${led('time.fullPorta','Full porta',338,162)}
 ${panel(442,78,114,102,'Tracking',50,56)}${tab('tracking','velocity','Velocity tracking','Vol',443,79,26,18)}${tab('tracking','key','Keyboard tracking','Key',469,79,26,18)}${knob('track.@.pan',464,120,29,'violet','Pan',141)}${knob('track.@.modX',504,120,29,'lime','Mod X',141)}${knob('track.@.modY',536,120,29,'gold','Mod Y',141)}${text('Mid',456,162)}${slider('track.@.mid','Middle',480,162,68,'amber')}
 ${panel(12,186,69,124,'Group',34)}${text('Cut',22,226)}${lcd('cut','Cut',44,216,30)}${text('By',27,255)}${lcd('cutBy','Cut by',44,245,30)}${button('cutSelf','Cut self',16,275,61,30)}
 ${panel(87,186,231,124,'Arpeggiator',70,118)}${[['off','off','Off'],['up','up','Up'],['down','down','Down'],['up_down','upDown','Up-down'],['up_down_twice','upDownTwice','Up-down, ends twice'],['random','random','Random']].map(([value,name,label],index)=>choice('arp.direction',value,label,icon(name,13),88+index*19,187,19,18)).join('')}
 ${knob('arp.timeBeats',109,228,29,'amber','Time',249)}${knob('arp.gate',143,228,29,'amber','Gate',249)}${text('Range',167,227)}${lcd('arp.range','Range in octaves',204,216,24)}${text('Repeat',247,227)}${lcd('arp.repeat','Repeat',287,216,24)}${led('arp.slide','Slide',101,282)}${text('Chord',167,282)}${select('arp.chord','Chord',203,271,107)}
 ${panel(324,186,232,124,'Echo delay / fat mode',119,15)}<button type="button" class="sw-arrow" data-action="echoPresets" aria-label="Echo presets" title="Echo presets" style="${box(326,190,12,12)}"></button>${[['feed','Feed','blue',346],['pan','Pan','violet',378],['modX','Mod X','lime',420],['modY','Mod Y','gold',452],['pitchCents','Pitch','red',494],['timeBeats','Time','amber',536]].map(([name,label,tint,x])=>knob(`echo.${name}`,x,228,29,tint,label,249)).join('')}
 ${text('Echoes',332,282)}${lcd('echo.count','Echoes',374,273,30)}${led('echo.pingPong','Ping pong',542,272,'before')}${led('echo.fat','Fat mode',542,292,'before')}
</div>`;
/** Root note, key zone and preview keyboard: the same on both pages. */
const rootPanel=()=>`<div class="sw-page" data-page="root">
 <section class="sw-panel" style="${box(12,316,544,138)}"><h3 class="sw-root"></h3></section>
 ${button('resetRoot','Reset',16,340,46,20)}${led('key.mainPitch','Enable main pitch',81,350)}${led('key.addToKey','Add to key',200,350)}${text('Fine tune',280,350)}${slider('key.fineCents','Fine tune',332,350,106,'red')}<button type="button" class="sw-icon-button" data-action="bigKeys" aria-label="Large keys" title="Large keys" style="${box(533,340,20,20)}">${icon('hand',19)}</button>
 <div class="sw-keys" role="slider" tabindex="0" aria-label="Root note" aria-valuemin="0" aria-valuemax="127" style="${box(13,365,542,74)}"><svg aria-hidden="true"></svg></div>
 <div class="sw-key-scroll" style="${box(13,439,542,14)}"><button type="button" data-keys="-1" aria-label="Lower keys">‹</button><div><i></i></div><button type="button" data-keys="1" aria-label="Higher keys">›</button></div>
</div>`;

/** The preview keyboard. White keys take equal room and black ones sit where the original's do, in 13ths of a white key. */
export const KEYS={ruler:15,height:74,black:40,small:13,large:20,thumb:57};
const WHITE=[0,null,1,null,2,3,null,4,null,5,null,6],BLACK=[null,8,null,23,null,null,47,null,61,null,75,null];
export const keyLeft=(pitch,white)=>{const octave=Math.floor(pitch/12)*7*white,at=pitch%12;return octave+(WHITE[at]===null?BLACK[at]*white/13:WHITE[at]*white);};
export const isBlackKey=pitch=>WHITE[pitch%12]===null;
export const keyboardWidth=white=>keyLeft(127,white)+white;
export function keyboardSvg(white,noteName){
 const width=keyboardWidth(white),notes=Array.from({length:128},(_,pitch)=>pitch);
 return`<g class="whites">${notes.filter(pitch=>!isBlackKey(pitch)).map(pitch=>`<rect class="white${pitch%12?'':' c'}" data-pitch="${pitch}" x="${keyLeft(pitch,white).toFixed(2)}" width="${white}" height="${KEYS.height}"/>`).join('')}</g><path class="edge" d="M0 ${KEYS.ruler-.5}H${width}"/>${notes.filter(pitch=>pitch%12===0).map(pitch=>`<text x="${keyLeft(pitch,white)+.5}" y="11.500">${noteName(pitch)}</text>`).join('')}<g class="blacks">${notes.filter(isBlackKey).map(pitch=>`<rect class="black" data-pitch="${pitch}" x="${keyLeft(pitch,white).toFixed(2)}" y="${KEYS.ruler}" width="${(white*8/13).toFixed(2)}" height="${KEYS.black}"/>`).join('')}</g><rect class="outside" data-side="low" height="${KEYS.height}"/><rect class="outside" data-side="high" height="${KEYS.height}"/>`;
}
/** The key at a point of the keyboard (x from its first key, y from its top). */
export function keyAt(x,y,white){
 const octave=Math.floor(x/(7*white)),inside=x-octave*7*white;let pitch=octave*12+WHITE.indexOf(Math.max(0,Math.min(6,Math.floor(inside/white))));
 if(y>=KEYS.ruler&&y<KEYS.ruler+KEYS.black){const at=inside*13/white,black=BLACK.findIndex(left=>left!==null&&at>=left&&at<left+8);if(black>=0)pitch=octave*12+black;}
 return Math.max(0,Math.min(127,pitch));
}

export const windowHtml=()=>`<div class="sampler-window"><svg class="sw-defs" width="0" height="0" aria-hidden="true"><linearGradient id="sw-knob-face" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#474f56"/><stop offset=".5" stop-color="#3b4248"/><stop offset="1" stop-color="#2b3035"/></linearGradient></svg>
 <div class="sw-tabs" role="tablist">${[['smp','wave','Sampler'],['env','envelope','Envelope'],['misc','wrench','Miscellaneous']].map(([key,name,label])=>`<button type="button" role="tab" data-set="page" data-value="${key}" aria-label="${label}" title="${label}">${icon(name,26)}</button>`).join('')}</div>
 ${led('on','On',349,44,'green lone')}${caption('On',349,64)}${knob('pan',383,43,28,'cyan','Pan',64)}${knob('volume',415,43,28,'green','Vol',64)}
 ${number('range','Pitch range in semitones',box(453,32,43,23))}${knob('pitch',453,43,28,'red','Pitch',64)}${caption('Range',480,64,'dim')}${number('track','Mixer track',box(515,32,40,23))}${caption('Track',535,64)}
 ${samplerPage()}${envelopePage()}${miscPage()}${rootPanel()}<input class="sw-upload" type="file" accept="audio/*,.wav,.mp3,.aif,.aiff,.flac,.ogg,.m4a" hidden><p class="sw-status" role="status"></p></div>`;
