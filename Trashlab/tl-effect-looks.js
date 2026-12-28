/** How each effect card is laid out: which control sits where, its label and size, and the drawing behind it.
 *
 * Pure data and SVG strings, no DOM. A control is written "parameter id|Label|size":
 *   t, c, m   small, medium and large knob      + after the size: dots with − and + instead of an arc      . : dots only
 *   d         dropdown                          s: two-way switch
 * A card is one of three kinds: rows of knobs on a dark panel, a `line` (one large sliding line over a drawing, with
 * small sliders below) or a coloured `pedal`. Parameters a look does not name are added at the end, so nothing is lost;
 * `only` marks looks that show just the named ones (the rest stays in All parameters).
 */
const parse=text=>{const [id,label,kind='t']=text.split('|');return{id,label:label||null,size:kind[0],dots:/[.+]/.test(kind),signs:kind.includes('+')};};
const grid=rows=>rows.map(row=>row.map(parse));
const AMBER='#ffaf13',CYAN='#00c6d1',GREEN='#00c37d',VIOLET='#e268ff',PURPLE='#b400ff',ORANGE='#ff690d',RED='#f12c18';
const panel=(width,rows,extra={})=>({kind:'panel',width,rows:grid(rows),...extra});
const line=(width,art,accent,main,minis,extra={})=>({kind:'line',width,art,accent,main:parse(main),rows:grid(minis),...extra});
const pedal=(width,hue,pattern,big,small,extra={})=>({kind:'pedal',width,hue,pattern,rows:grid([big,small].filter(row=>row.length)),...extra});

export const LOOKS={
 // ── level
 gain:panel(170,[['gain_db|Gain|c+']]),
 compressor:panel(260,[['attack_ms|Attack|t','release_ms|Release|t','threshold_db|Threshold|t'],['ratio|Ratio|t','knee_db|Knee|t','makeup_db|Gain|t+']]),
 opto:panel(240,[['makeup_db|Gain|c','threshold_db|Squeeze|c'],['attack_ms|Attack|t','release_ms|Release|t','ratio|Ratio|t']],{only:true}),
 'pedal-slate':pedal(224,'slate','links',['threshold_db|Sustain|m','makeup_db|Volume|m'],[],{only:true}),
 'vintage-compressor':panel(312,[['input_db|Input|t+','output_db|Output|t+','attack_ms|Attack|t','release_ms|Release|t'],['ratio|Ratio|d']],{stops:{ratio:[4,8,12,20]}}),
 'vintage-limiter':panel(280,[['input_db|Gain|t','attack_ms|Attack|t','release_ms|Release|t'],['knee_db|Knee|t','enhance|Enhance|t','output_db|Volume|t']]),
 limiter:line(280,'peaks',AMBER,'ceiling_db|Ceiling',[['gain_db|Gain','release_ms|Release']]),
 transient:panel(240,[['transient_db|Transient|c','sustain_db|Sustain|c'],['makeup_db|Gain|t+']]),
 // ── tone
 exciter:panel(220,[['tune_hz|Tune|t.','harmonics_pct|Harmonics|t'],['threshold_db|Threshold|t','mix_pct|Mix|t']]),
 feedback:panel(240,[['amount_pct|Amount|c']]),
 cabinet:panel(250,[['cabinet_model|Cabinet|d'],['mic_model|Mic|d'],['position_pct|Mic Position|t','mix_pct|Mix|t']]),
 'amp-wide':panel(456,[['mode|Model|d','cabinet_model|Cabinet|d'],['drive_db|Drive|t','bass_db|Bass|t','mid_db|Mid|t','treble_db|Treble|t','presence_db|Presence|t','output_db|Volume|t'],['tone_hz|Tone|t','mix_pct|Mix|t','bias_pct|Tape Bias|t','speed_ips|Tape Speed|t','wow_pct|Flutter|t']]),
 amp:panel(312,[['drive_db|Drive|t','bass_db|Bass|t','mid_db|Mid|t','treble_db|Treble|t'],['presence_db|Presence|t','output_db|Volume|t','cabinet_model|Cabinet|d']],{only:true}),
 tape:panel(280,[['drive_db|Drive|t','bias_pct|Bias|t','speed_ips|Speed|t'],['wow_pct|Flutter|t','output_db|Volume|t']],{only:true}),
 width:panel(210,[['crossover_hz|Crossover|c.'],['lower_width_pct|Low|t','upper_width_pct|High|t']],{gap:46}),
 // ── drive
 drive:line(300,'saw',RED,'drive_db|Drive',[['tone_hz|Tone','output_db|Volume','mix_pct|Mix']]),
 'drive-knobs':panel(232,[['drive_db|Drive|t','output_db|Volume|t'],['tone_hz|Tone|t']],{only:true}),
 clip:line(420,'saw',RED,'drive_pct|Drive',[['tone_hz|Tone','symmetry_pct|Symmetry','clip_filter_hz|Filter','mix_pct|Mix'],['input_gain_db|Input','output_gain_db|Output','post_lp_hz|Low Pass','high_shelf_hz|High Shelf','high_shelf_gain_db|Shelf Gain']]),
 bitcrusher:line(430,'steps',PURPLE,'downsample|Intensity',[['bit_depth|Bits','mix_pct|Mix','clipper_pct|Clipper','fidelity_db|Fidelity'],['input_db|Input','output_db|Output','smoothing|Smoothing|d']]),
 crush:panel(350,[['downsample|Crush|c','clipper_pct|Clipper|c','fidelity_db|Fidelity|c'],['smoothing|Smoothing|d'],['input_db|Input|c','mix_pct|Mix|c','output_db|Output|c']],{only:true,gap:42}),
 'pedal-red':pedal(204,'red','hexagons',['drive_db|Fuzz|m'],['output_db|Volume|c'],{only:true}),
 'pedal-blue':pedal(216,'blue','stars',['drive_db|Drive|m','output_db|Volume|m'],['tone_hz|Tone|c'],{only:true}),
 'pedal-amber':pedal(220,'amber','blocks',['drive_db|Distortion|m'],['output_db|Volume|c'],{only:true}),
 'pedal-green':pedal(242,'green','cubes',['drive_db|Drive|m','output_db|Volume|m'],['tone_hz|Tone|c'],{only:true}),
 'pedal-coal':pedal(208,'coal','triangles',['drive_db|Distortion|m','output_db|Volume|m'],['tone_hz|Filter|c'],{only:true}),
 'pedal-grey':pedal(200,'grey','leaves',['drive_db|Sustain|m','output_db|Volume|m'],['tone_hz|Tone|c'],{only:true}),
 'pedal-black':pedal(240,'black','shards',['drive_db|Distortion|m','output_db|Volume|m'],['bass_db|Bass|c','treble_db|Treble|c'],{only:true}),
 // ── movement
 chorus:line(300,'blob',CYAN,'depth_pct|Depth',[['rate_hz|Speed','mix_pct|Mix','spread_deg|Spread']]),
 doubler:panel(232,[['depth_pct|Depth|c','spread_deg|Spread|c'],['rate_hz|Speed|t','mix_pct|Mix|t']],{only:true}),
 'pedal-navy':pedal(190,'navy','swell',['depth_pct|Depth|m'],['rate_hz|Speed|c'],{only:true}),
 'pedal-sky':pedal(260,'sky','scales',['depth_pct|Depth|m','mix_pct|Amount|m'],['rate_hz|Speed|c','bass_db|Bass|c','treble_db|Treble|c']),
 'pedal-orange':pedal(330,'orange','waves',['rate_hz|Speed|m'],['depth_oct|Depth|c','centre_hz|Centre|c','feedback_pct|Feedback|c','mix_pct|Mix|c']),
 'pedal-rust':pedal(208,'rust','folds',['rate_hz|Speed|m'],['feedback_pct|Resonance|c','mix_pct|Mix|c'],{only:true}),
 'phase-knob':panel(206,[['rate_hz|Speed|c']],{only:true}),
 tremolo:line(300,'sway',ORANGE,'stereo_deg|Spread',[['rate_hz|Speed','depth_pct|Depth','shape|Shape|d']]),
 pan:panel(200,[['rate_hz|Rate|t'],['stereo_deg|Spread|c'],['depth_pct|Depth|t']],{only:true}),
 pumper:panel(209,[['depth_pct|Amount|m'],['phase_deg|Phase|t','rate_hz|Time|t']],{gap:24}),
 'envelope-filter':panel(360,[['filter_mode|Filter Mode|d','polarity|Polarity|d'],['frequency_hz|Frequency|t.','resonance|Resonance|t.','sensitivity_pct|Sensitivity|t','drive_db|Drive|t'],['depth_pct|LFO Depth|t','rate_hz|LFO Rate|t','release_ms|Release|t','output_db|Volume|t','mix_pct|Mix|t']]),
 wah:panel(280,[['filter_mode|Filter Mode|d','polarity|Polarity|d'],['depth_pct|Depth|t','mix_pct|Amount|t','output_db|Volume|t'],['release_ms|Release|t','sensitivity_pct|Sensitivity|t','rate_hz|Speed|t']],{only:true}),
 dimension:panel(320,[['mode|Type|d'],['rate_hz|Rate|t','depth_pct|Depth|t','feedback_pct|Feedback|t'],['width_pct|Width|t','frequency_hz|Frequency|t.','mix_pct|Mix|t']]),
 // ── time and space
 delay:line(368,'rings',VIOLET,'feedback_pct|Feedback',[['time_ms|Time','tone_hz|Cutoff','mix_pct|Mix']]),
 echo:line(300,'rings',VIOLET,'decay_pct|Decay',[['delay_sec|Time','level_pct|Level']]),
 'delay-rings':line(480,'ripple',CYAN,'feedback_pct|Feedback',[['time_ms|Time','right_time_ms|Right Time','highpass_hz|High Pass','lowpass_hz|Low Pass'],['spread_pct|Spread','wet_pct|Wet','dry_pct|Dry','output_db|Volume','ping_pong|Ping Pong|d']]),
 'delay-orbit':line(600,'orbit',GREEN,'feedback_pct|Feedback',[['time_ms|Left Delay','right_time_ms|Right Delay','lowpass_hz|Cutoff','spread_pct|Spread','wet_pct|Mix']],{only:true}),
 'delay-knobs':panel(336,[['time_ms|Time|t','feedback_pct|Feedback|t','highpass_hz|High Pass|t','lowpass_hz|Low Pass|t'],['dry_pct|Dry Level|t','wet_pct|Wet Level|t','output_db|Volume|t']],{only:true}),
 reverser:panel(209,[['mix_pct|Mix|m'],['interval_sec|Time|t']]),
 reverb:line(320,'glow',ORANGE,'mix_pct|Mix',[['size_pct|Size','damping_pct|Damping','width_pct|Width']]),
 spring:line(300,'coil',PURPLE,'mix_pct|Amount',[['size_pct|Size','damping_pct|Damping','width_pct|Width']]),
 space:panel(224,[['mix_pct|Mix|t','width_pct|Width|t'],['size_pct|Size|t','damping_pct|Dampening|t.']]),
 hall:panel(232,[['mix_pct|Mix|m'],['size_pct|Size|t','damping_pct|Damping|t','width_pct|Width|t']]),
 // ── pitch
 pitch:panel(226,[['semitones|Shift|c'],['cents|Fine|t','mix_pct|Mix|t']]),
 harmony:panel(470,[['tonic|Root|d','scale_mode|Scale|d'],['octave_up_pct|Octave Up|t','fifth_up_pct|Fifth Up|t','fourth_up_pct|Fourth Up|t','third_up_pct|Third Up|t','dry_pct|Dry|t','tone_hz|Tone|t'],['octave_down_pct|Octave Down|t','fifth_down_pct|Fifth Down|t','fourth_down_pct|Fourth Down|t','third_down_pct|Third Down|t','double_octave_down_pct|Sub Octave|t']],{gap:14}),
 octaves:panel(228,[['octave_down_pct|Low Octave|t','double_octave_down_pct|Sub Octave|t'],['dry_pct|Dry|t','tone_hz|Tone|t']],{only:true}),
 autotune:panel(300,[['key|Key|t','scale|Scale|t','vocal_range|Vocal Range|t'],['retune_speed|Retune Speed|m'],['reference_pitch|Reference|t']],{hide:['bypass'],values:true}),
 // ── the sections of the multi-effect
 'module-comp':panel(390,[['mode|Type|d','detection|Detection|d'],['threshold_db|Threshold|t','ratio|Ratio|t','attack_ms|Attack|t','release_ms|Release|t'],['makeup_db|Gain|t+','mix_pct|Mix|t','auto_gain|Auto Gain|s']]),
 gate:line(390,'gate',AMBER,'threshold_db|Threshold',[['attack_ms|Attack','release_ms|Release','ratio|Ratio','hysteresis_db|Close','mix_pct|Mix']]),
 deesser:line(300,'dots',AMBER,'threshold_db|Threshold',[['frequency_hz|Frequency','mix_pct|Mix']]),
 'module-delay':line(390,'rings',VIOLET,'feedback_pct|Feedback',[['time_ms|Time','tone_hz|Tone','amount_pct|Amount','mix_pct|Mix','mode|Type|d'],['mod_rate_hz|Rate','mod_depth_pct|Depth','hp_hz|High Pass','lp_hz|Low Pass']]),
 'module-reverb':line(390,'glow',ORANGE,'mix_pct|Mix',[['predelay_ms|Pre-Delay','decay_pct|Saturation','width_pct|Width','high_cut_hz|High Cut']]),
 saturation:line(300,'saw',RED,'amount_pct|Amount',[['mix_pct|Mix','mode|Type|d']]),
 enhancer:panel(240,[['mix_pct|Mix|m'],['mode|Mode|d']],{only:true}),
 compander:panel(468,[['threshold_db|Compress|c','ratio|Expand|c','makeup_db|Makeup Gain|m'],['mode|Mode|d']],{only:true})
};
/** The look of Freestyle's own effects. */
export const TYPE_LOOKS={
 'native-amplify':'gain','native-compressor':'compressor','native-vintage-compressor':'vintage-compressor','native-vintage-limiter':'vintage-limiter','native-limiter':'limiter','native-transient-shaper':'transient',
 'native-harmonic-exciter':'exciter','native-feedback-suppressor':'feedback','native-cabinet-filter':'cabinet','native-tone-drive':'amp-wide','native-stereo-width':'width','native-distortion':'drive','native-clip-distortion':'clip','native-bitcrusher':'bitcrusher',
 'native-chorus':'chorus','native-advanced-chorus':'pedal-sky','native-phaser':'pedal-orange','native-tremolo':'tremolo','native-phase-tremolo':'pumper','native-envelope-filter':'envelope-filter',
 'native-delay':'delay','native-echo':'echo','native-advanced-delay':'delay-rings','native-reverse-delay':'reverser','native-reverb':'reverb','native-pitch':'pitch','native-harmony-shifter':'harmony',tuun:'autotune'
};
const MODULE_LOOKS={comp:'module-comp',comp2:'module-comp',gate:'gate',deess:'deesser',delay:'module-delay',reverb:'module-reverb',dim:'dimension',sat:'saturation'};
export const moduleLook=prefix=>LOOKS[MODULE_LOOKS[prefix.replace(/_$/,'')]]||null;
/** Looks that show one enabled section of the multi-effect as a card of its own. */
export const FOCUSED=new Set(['gate','deesser','compander','dimension','enhancer']);
/** EQ slots can show their bands as knobs instead of points on a curve. */
export const EQ_KNOBS={'eq-three':{width:260},'eq-easy':{width:448},filter:{width:220}};
/** A slot may name its look (`look`); otherwise its type decides. Unknown names fall back to the type. */
export function lookOf(plugin){const type=String(plugin?.type_id??plugin?.typeId??plugin?.type??'').toLowerCase(),named=String(plugin?.look??'');if(Object.hasOwn(LOOKS,named)||Object.hasOwn(EQ_KNOBS,named))return named;return TYPE_LOOKS[type]||null;}
/** Place parameters ({id,name,…}) into a look: {main, rows:[[{item,label,size,…}]], extra:[item]}. */
export function placeControls(look,items){
 const left=new Map(items.map(item=>[item.id,item])),take=spec=>{const item=left.get(spec.id);if(!item)return null;left.delete(spec.id);return{...spec,item,label:spec.label||item.name};};
 for(const id of look.hide||[])left.delete(id);
 const main=look.main?take(look.main):null,rows=look.rows.map(row=>row.map(take).filter(Boolean)).filter(row=>row.length);
 return{main,rows,extra:look.only?[]:[...left.values()]};
}

// ── the drawings behind a sliding line. Each returns markup for a w × h box; `at` is the line's position (0…1).
const n=value=>Number(value.toFixed(2)),wave=(w,step,fn)=>{let d='';for(let x=0;x<=w;x+=step)d+=`${x?'L':'M'}${n(x)} ${n(fn(x))}`;return d;};
const blobPath=(cx,cy,r,amount,lobes,turn)=>{let d='';for(let i=0;i<=72;i++){const a=i/72*Math.PI*2,q=r*(1+amount*Math.sin(a*lobes+turn)*(.75+.25*Math.sin(a*2+turn*1.7)));d+=`${i?'L':'M'}${n(cx+q*Math.cos(a))} ${n(cy+q*Math.sin(a))}`;}return d+'Z';};
// A fixed scatter, so the dots stay where they are between repaints.
const DOTS=(()=>{let seed=7;const next=()=>(seed=(seed*16807)%2147483647)/2147483647;return Array.from({length:230},()=>({x:next(),y:next(),r:.8+next()*1.7}));})();
export const ARTS={
 rings:({w,h,c,at})=>[16,34,52,70,88].map((r,i)=>`<circle cx="${w/2}" cy="${h/2}" r="${r}" fill="none" stroke="${c}" stroke-width="1.5" opacity="${n(Math.max(.06,.95*(.28+.7*at)**(i*.75)))}"/>`).join(''),
 ripple:({w,h,c,at})=>Array.from({length:15},(_,i)=>`<circle cx="${w/2}" cy="${h}" r="${10+i*9}" fill="none" stroke="${i<2+at*6?c:'#c2d7f2'}" opacity="${n(Math.max(.05,(.2+.75*at)*(1-i/15)**1.6))}"/>`).join(''),
 orbit:({w,h,c,at})=>[5,4,3,2,1].map(i=>[-1,1].map(side=>`<circle cx="${n(w/2+side*i*24)}" cy="${h/2}" r="${n(32-i*1.5)}" fill="none" stroke="${c}" opacity="${n(Math.max(.05,.75*(.2+.8*at)**(i*.9)))}"/>`).join('')).join('')+`<circle cx="${w/2}" cy="${h/2}" r="32" fill="none" stroke="${c}" stroke-width="2"/>`,
 blob:({w,h,c,at})=>[[.34,5,.4,.28],[.25,5,1.5,.45],[.15,4,2.4,.65]].map(([amount,lobes,turn,opacity])=>`<path d="${blobPath(w/2,h/2,36,amount*at,lobes,turn)}" fill="none" stroke="${c}" opacity="${opacity}"/>`).join('')+`<circle cx="${w/2}" cy="${h/2}" r="32" fill="none" stroke="${c}" stroke-width="1.5"/>`,
 glow:({w,h,c,at,id})=>`<defs><radialGradient id="${id}"><stop offset="0" stop-color="${c}" stop-opacity=".5"/><stop offset=".55" stop-color="${c}" stop-opacity=".32"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient></defs><ellipse cx="${w/2}" cy="${h/2}" rx="${n(34+at*105)}" ry="${n(34+at*50)}" fill="url(#${id})"/><circle cx="${w/2}" cy="${h/2}" r="32" fill="none" stroke="${c}" opacity=".75"/>`,
 coil:({w,h,c,at,id})=>`<defs><radialGradient id="${id}"><stop offset="0" stop-color="${c}" stop-opacity=".45"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient></defs><circle cx="${w/2}" cy="${h/2-6}" r="${n(34+at*60)}" fill="url(#${id})"/>`+[14,20,29].map((r,i)=>`<circle cx="${n(w/2-3+i*(1+at*4))}" cy="${n(h/2-6+i*2)}" r="${r}" fill="none" stroke="${c}" stroke-width="1.5" opacity="${n(1-i*.3)}"/>`).join(''),
 saw:({w,h,c,at})=>{const base=x=>h/2-Math.sin(x/w*Math.PI*4+.35)*h*.36*(.82+.18*Math.sin(x/w*5)),bite=1+at*9;return`<path d="${wave(w,4,base)}" fill="none" stroke="#c2d7f2" opacity=".28"/><path d="${wave(w,2.5,x=>base(x)+(Math.round(x/2.5)%2?bite:-bite)*.5)}" fill="none" stroke="${c}" stroke-width="1.3" stroke-linejoin="round"/>`;},
 steps:({w,h,c,at})=>{const base=x=>h/2-Math.sin(x/w*Math.PI*4+.35)*h*.38*(.82+.18*Math.sin(x/w*5)),size=3+at*15;let d='',y=null;for(let x=0;x<w;x+=size){const next=base(x+size/2);d+=y===null?`M0 ${n(next)}`:`V${n(next)}`;d+=`H${n(Math.min(w,x+size))}`;y=next;}return`<path d="${wave(w,4,base)}" fill="none" stroke="#c2d7f2" opacity=".25"/><path d="${d}" fill="none" stroke="${c}" stroke-width="1.5"/>`;},
 sway:({w,h,c,at})=>{const lane=shift=>{let d='';for(let y=0;y<=h;y+=2)d+=`${y?'L':'M'}${n(w/2+Math.sin(y/h*Math.PI*7+shift)*24)} ${y}`;return d;};return`<path d="${lane(0)}L${w/2} ${h}L${w/2} 0Z" fill="${c}" opacity=".18"/><path d="${lane(at*Math.PI)}" fill="none" stroke="${c}" opacity=".4"/><path d="${lane(0)}" fill="none" stroke="${c}" stroke-width="1.5"/>`;},
 gate:({w,h,c,y})=>{const base=x=>h/2-Math.sin(x/w*Math.PI*4+.2)*h*.4*(.86+.14*Math.sin(x/w*4+1));let d='',open=false;for(let x=0;x<=w;x+=2){const v=base(x);if(v<y){d+=`${open?'L':'M'}${x} ${n(v)}`;open=true;}else open=false;}return`<path d="${wave(w,3,base)}" fill="none" stroke="#c2d7f2" stroke-dasharray="4 4" opacity=".3"/><path d="${d}" fill="none" stroke="${c}" stroke-width="1.5"/>`;},
 dots:({w,h,c,y,values})=>{const hz=values.frequency_hz??6000,left=Math.log(Math.max(800,hz)/800)/Math.log(15)*(w-28);return`<rect x="${n(left)}" y="${n(y)}" width="28" height="${n(h-y)}" fill="${c}" opacity=".2"/><path d="M${n(left)} 0V${h}M${n(left+28)} 0V${h}" stroke="${c}" opacity=".45"/>`+DOTS.map(dot=>{const x=dot.x*w,top=h*(1-(1-dot.y)**1.5),hit=x>left&&x<left+28;return`<circle cx="${n(x)}" cy="${n(top)}" r="${n(dot.r)}" fill="${hit&&top>y?c:'#c2d7f2'}" opacity="${hit&&top>y?1:hit?.12:.22}"/>`;}).join('');},
 peaks:({w,h,c,y})=>Array.from({length:Math.floor(w/7)},(_,i)=>{const level=(.35+.6*Math.abs(Math.sin(i*.55)*Math.cos(i*.17+.4)))*h,top=h-level;return`<rect x="${i*7+1}" y="${n(Math.max(top,y))}" width="4" height="${n(h-Math.max(top,y))}" rx="1" fill="#c2d7f2" opacity=".16"/>${top<y?`<rect x="${i*7+1}" y="${n(top)}" width="4" height="${n(y-top)}" rx="1" fill="${c}" opacity=".8"/>`:''}`;}).join('')
};

// ── line patterns at the foot of a pedal (w wide, 124 high). Geometry only: every cell is computed here.
const H=124,poly=(points,close=true)=>`M${points.map(([x,y])=>`${n(x)} ${n(y)}`).join('L')}${close?'Z':''}`;
const hexagon=(cx,cy,s)=>poly([0,1,2,3,4,5].map(i=>{const a=Math.PI/180*(60*i-90);return[cx+s*Math.cos(a),cy+s*Math.sin(a)];})),flatHex=(cx,cy,s)=>poly([0,1,2,3,4,5].map(i=>{const a=Math.PI/3*i;return[cx+s*Math.cos(a),cy+s*Math.sin(a)];}));
const cells=(w,dx,dy,fn)=>{let d='';for(let row=0;row*dy<H+dy;row++)for(let col=-1;col*dx<w+dx;col++)d+=fn(col*dx+(row%2?dx/2:0),row*dy,row,col);return d;};
export const PATTERNS={
 hexagons:w=>{const s=26;let d='';for(let col=-1;col*s*1.5<w+s;col++)for(let row=0;row<4;row++)d+=flatHex(col*s*1.5,20+row*s*1.732+(col%2?s*.866:0),s);return d;},
 blocks:w=>cells(w,48,42,(x,y,row,col)=>row===0&&col%2?'':hexagon(x+6,y+26,20)+hexagon(x+6,y+40,20)),
 cubes:w=>cells(w,52,45,(x,y,row,col)=>row===0&&col%2===0?'':hexagon(x+8,y+28,26)+`M${n(x+8)} ${y+28}V${y+54}M${n(x+8)} ${y+28}L${n(x+8-22.5)} ${y+15}M${n(x+8)} ${y+28}L${n(x+8+22.5)} ${y+15}`),
 stars:w=>{let d='';for(let y=6;y<H;y+=38)d+=`M0 ${y}H${w}`;for(let x=-H;x<w+H;x+=44)d+=`M${x} 6L${n(x+H*.577)} ${H}M${x} 6L${n(x-H*.577)} ${H}`;return d;},
 triangles:w=>cells(w,56,48,(x,y,row,col)=>(row===0&&col%2?'':poly([[x,y],[x+28,y+48],[x-28,y+48]])+poly([[x,y+20],[x+16,y+48],[x-16,y+48]],false))+`M${n(x+28)} ${y+48}L${n(x+56)} ${y}`),
 leaves:w=>cells(w,28,44,(x,y,row,col)=>{const up=col%2?1:-1,a=y+(row%2?0:12);return poly([[x+3,a+12*(up>0?1:0)],[x+25,a+12*(up>0?0:1)],[x+25,a+34+12*(up>0?0:1)],[x+3,a+34+12*(up>0?1:0)]]);}),
 shards:w=>cells(w,62,54,(x,y)=>poly([[x,y+14],[x+18,y+2],[x+40,y+10],[x+44,y+34],[x+20,y+44],[x+2,y+36]])+`M${n(x+44)} ${y+34}L${n(x+62)} ${y+14}M${n(x+20)} ${y+44}L${n(x+14)} ${y+58}`),
 waves:w=>Array.from({length:11},(_,i)=>wave(w,3,x=>8+i*11.500-Math.sin(x/w*Math.PI*4.500+1)*5)).join(''),
 swell:w=>[[14,.9,0,26],[10,1.6,1.4,48],[13,1.1,2.6,74],[7,2,.5,102]].map(([size,turns,shift,top])=>wave(w,3,x=>top-Math.sin(x/w*Math.PI*2*turns+shift)*size)).join(''),
 folds:w=>Array.from({length:10},(_,i)=>{const y=8+i*13;return`M-10 ${y}Q${n(w*.12)} ${y-10} ${n(w*.22)} ${y+12}L${n(w*.34)} ${y+36}Q${n(w*.4)} ${y+46} ${n(w*.52)} ${y+34}L${n(w*.82)} ${y+4}Q${n(w*.94)} ${y-6} ${w+10} ${y+10}`;}).join(''),
 links:w=>cells(w,44,34,(x,y,row,col)=>(row+col)%2?`M${n(x+12)} ${y+8}a9 9 0 1 1 0 18a9 9 0 1 1 0-18`:`M${n(x)} ${y+8}h26a9 9 0 1 1 0 18h-26a9 9 0 1 1 0-18`),
 diamonds:w=>[[.12,40],[.88,40],[.3,70],[.7,70]].flatMap(([x,top])=>[0,1,2].map(i=>poly([[w*x+i*13,top+i*13],[w*x+42,top+42],[w*x,top+84],[w*x-42,top+42]],false))).join('')
};
/** Overlapping scales need filled circles, back to front. */
export function patternMarkup(name,w){
 if(name==='scales'){let out='';for(let row=0;row<5;row++)for(let col=-1;col<w/76+1;col++)for(const r of [44,35,26,17,8])out+=`<circle cx="${n(col*76+(row%2?38:0)+20)}" cy="${n(52+row*21)}" r="${r}" fill="var(--card)" stroke="var(--dots)"/>`;return out;}
 const draw=PATTERNS[name];return draw?`<path d="${draw(w)}" fill="none" stroke="var(--dots)"/>`:'';
}
export const PATTERN_HEIGHT=H;

/** Small drawing for the effect list: a miniature of the card's own layout. */
export function thumbnail(name){
 const look=LOOKS[name],box=(inner,fill='#23272c')=>`<svg viewBox="0 0 72 72" aria-hidden="true"><rect width="72" height="72" rx="8" fill="#181b1f"/><rect x="6" y="8" width="60" height="56" rx="4" fill="${fill}"/><rect x="30" y="12" width="12" height="2" rx="1" fill="#c2d7f2" opacity=".35"/>${inner}</svg>`;
 const knob=(x,y,r,color='#8593a6')=>`<circle cx="${n(x)}" cy="${n(y)}" r="${r}" fill="${color}"/><path d="M${n(x)} ${n(y-r+1)}v${n(r*.6)}" stroke="#23272c" stroke-width="1.4"/>`;
 if(name==='faders')return box([14,22,30,38,46,54].map((x,i)=>`<path d="M${x+2} 20V50" stroke="#0006" stroke-width="2.500" stroke-linecap="round"/><rect x="${x-1}" y="${[30,26,34,28,38,31][i]}" width="6" height="7" rx="1.500" fill="#fff"/>`).join(''),'#aea69b');
 if(name==='eq')return box('<path d="M8 42C18 26 26 30 34 34S52 46 64 36V60H8z" fill="#00c6d1" opacity=".22"/><path d="M8 42C18 26 26 30 34 34S52 46 64 36" fill="none" stroke="#3fb8c1" stroke-width="2"/><circle cx="20" cy="31" r="2" fill="#fff"/><circle cx="37" cy="36" r="3.500" fill="#3fb8c1" stroke="#fff"/><circle cx="54" cy="42" r="2" fill="#fff"/>');
 if(name==='multiband')return box('<rect x="9" y="28" width="16" height="33" fill="#3a8f98"/><rect x="27" y="34" width="9" height="27" fill="#3b424a"/><rect x="38" y="22" width="14" height="39" fill="#3b424a"/><rect x="54" y="38" width="9" height="23" fill="#3b424a"/><path d="M9 28h16M27 34h9M38 22h14M54 38h9" stroke="#fff" opacity=".6"/>');
 if(name==='modules')return box([20,29,38,47].map((y,i)=>`<rect x="10" y="${y}" width="20" height="6" rx="3" fill="${i?'#3b424a':'#8593a6'}"/>`).join('')+knob(42,28,5)+knob(56,28,5)+knob(42,46,5)+knob(56,46,5));
 if(!look)return box('<rect x="14" y="20" width="44" height="26" rx="3" fill="#14171a"/><path d="M17 36c6-14 10 8 16-4s10 10 22-6" fill="none" stroke="#8593a6" stroke-width="1.500"/>'+knob(22,55,4)+knob(36,55,4)+knob(50,55,4));
 if(look.kind==='line')return box(`<g transform="translate(6 16) scale(${n(60/look.width)} .3)">${ARTS[look.art]({w:look.width,h:100,c:look.accent,at:.6,y:45,values:{},id:`tl-thumb-${name}`})}</g><path d="M6 34H66" stroke="#fff"/><rect x="25" y="30" width="22" height="8" rx="4" fill="#14171a" stroke="#fff"/>`+[14,32,50].map(x=>`<path d="M${x} 50v9" stroke="${look.accent}"/><rect x="${x+3}" y="53" width="9" height="3" rx="1.500" fill="#8593a6"/>`).join(''));
 const card=PEDAL_COLORS[look.hue],knobs=look.rows.map((row,r)=>row.map((spec,c)=>{const x=36+(c-(row.length-1)/2)*Math.min(18,50/row.length),y=24+r*(look.rows.length>2?14:19);return spec.size==='d'?`<rect x="${n(x-Math.min(18,40/row.length))}" y="${y-4}" width="${n(Math.min(36,80/row.length))}" height="8" rx="4" fill="#3b424a"/>`:spec.size==='s'?'':knob(x,y+2,{t:4.2,c:5.5,m:8}[spec.size]||4.2,card?'#fff':'#8593a6');}).join('')).join('');
 return box((card?`<g transform="translate(6 44) scale(${n(60/look.width)} .16)" style="--dots:${card[1]};--card:${card[0]}" opacity=".8" stroke-width="3">${patternMarkup(look.pattern,look.width)}</g>`:'')+knobs,card?.[0]);
}
/** Pedal colours: card, dots and pattern. */
export const PEDAL_COLORS={taupe:['#aea69b','#93857b'],sky:['#8fbfcb','#539ac1'],amber:['#e1a54b','#ca7900'],red:['#8c2727','#b9524b'],green:['#065a3d','#2c9856'],orange:['#b75b10','#c0b337'],navy:['#020039','#147489'],rust:['#7e3226','#561818'],slate:['#4d515e','#232b2d'],coal:['#12181c','#3c4446'],black:['#1a1918','#8d461d'],blue:['#1d346f','#2659a5'],grey:['#bac4cf','#ad8787']};
