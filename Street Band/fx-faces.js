/** What the window of each of Freestyle's own effects looks like: its plate, its picture and where its controls sit.
 *
 * Data and pure functions only (fx-window.js builds the page, fx-art.js draws the pictures). A control is named by the id
 * the effect reports: 'id|Label|size', size xl, l, m, s (knobs), d (list), b (buttons), w (switch), f (fader). Whatever a face
 * does not name is still shown, below the others, so no setting can get lost. */
import {NOTE_NAMES} from './fx-art.js';
const clamp=(value,min=0,max=1)=>Math.max(min,Math.min(max,value));

/** plate: colours and material (fx-window.css) · knob: cap, metal, pointer or glass · art: [picture, width, height]
 *  drag: what moving the hand on the picture turns · side: the picture stands left of the controls. */
export const FACES={
 // ── space
 'native-reverb':{plate:'hall',knob:'glass',art:['room',520,190],drag:{x:'size_pct',y:'mix_pct'},rows:[['size_pct|Size|l','damping_pct|Damping|l','width_pct|Width|l','mix_pct|Wet|l']]},
 'native-delay':{plate:'dusk',knob:'glass',art:['taps',500,150],drag:{x:'time_ms',y:'feedback_pct'},rows:[['time_ms|Time|xl','feedback_pct|Feedback|l','tone_hz|Tone|m','mix_pct|Wet|m']]},
 'native-echo':{plate:'pond',knob:'glass',art:['rings',420,190],drag:{x:'delay_sec',y:'decay_pct'},rows:[['delay_sec|Time|l','decay_pct|Decay|l','level_pct|Level|l']]},
 'native-advanced-delay':{plate:'bank',knob:'cap',art:['pingpong',620,170],drag:{x:'time_ms',y:'feedback_pct'},rows:[['time_ms|Left|l','right_time_ms|Right|l','feedback_pct|Feedback|l','ping_pong|Ping pong|w'],['highpass_hz|Low cut|m','lowpass_hz|High cut|m','spread_pct|Spread|m','dry_pct|Dry|m','wet_pct|Wet|m','output_db|Volume|m']]},
 'native-reverse-delay':{plate:'rewind',knob:'metal',art:['backwards',420,150],drag:{x:'interval_sec',y:'mix_pct'},rows:[['interval_sec|Length|xl','mix_pct|Wet|xl']]},
 // ── pitch
 tuun:{plate:'voice',knob:'cap',art:['tuner',560,228],keys:'key',rows:[['key|Key|d','scale|Scale|b','vocal_range|Voice|d'],['retune_speed|Speed|xl','reference_pitch|Reference|m']],hide:['bypass']},
 'native-pitch':{plate:'wheel',knob:'metal',art:['wheel',400,190],drag:{x:'semitones'},rows:[['semitones|Semitones|xl','cents|Fine|l','mix_pct|Wet|l']]},
 'native-harmony-shifter':{plate:'choir',knob:'cap',art:['choir',640,170],rows:[['tonic|Root|d','scale_mode|Scale|d','dry_pct|Lead|m','tone_hz|Tone|m'],['double_octave_down_pct|−2 Oct|f','octave_down_pct|−1 Oct|f','fifth_down_pct|−5th|f','fourth_down_pct|−4th|f','third_down_pct|−3rd|f','third_up_pct|+3rd|f','fourth_up_pct|+4th|f','fifth_up_pct|+5th|f','octave_up_pct|+1 Oct|f']]},
 // ── level
 'native-compressor':{plate:'steel',knob:'cap',art:['squash',540,190],drag:{x:'threshold_db',y:'ratio',down:true},rows:[['threshold_db|Threshold|l','ratio|Ratio|l','knee_db|Knee|m','attack_ms|Attack|m','release_ms|Release|m','makeup_db|Gain|l']]},
 'native-vintage-compressor':{plate:'rackblue',knob:'metal',art:['needle',230,130],side:true,rows:[['input_db|Input|xl','output_db|Output|xl'],['attack_ms|Attack|m','release_ms|Release|m','ratio|Ratio|b']],stops:{ratio:[4,8,12,20]}},
 'native-vintage-limiter':{plate:'cream',knob:'pointer',art:['needle',250,140],side:true,rows:[['input_db|Gain|l','enhance|Enhance|l','output_db|Volume|l'],['attack_ms|Attack|m','release_ms|Release|m','knee_db|Knee|m']]},
 'native-limiter':{plate:'brick',knob:'cap',art:['ceiling',520,170],drag:{x:'gain_db',y:'ceiling_db'},rows:[['gain_db|Gain|xl','ceiling_db|Ceiling|xl','release_ms|Release|l']]},
 'native-transient-shaper':{plate:'punch',knob:'glass',art:['punch',440,160],drag:{x:'sustain_db',y:'transient_db'},rows:[['transient_db|Attack|xl','sustain_db|Sustain|xl','makeup_db|Gain|m']]},
 'native-amplify':{plate:'plain',knob:'metal',art:['level',360,90],drag:{x:'gain_db'},rows:[['gain_db|Gain|xl']]},
 // ── tone
 'native-harmonic-exciter':{plate:'gold',knob:'glass',art:['sparkle',480,160],drag:{x:'tune_hz',y:'harmonics_pct'},rows:[['tune_hz|Tune|l','harmonics_pct|Harmonics|l','threshold_db|Threshold|m','mix_pct|Wet|m']]},
 'native-feedback-suppressor':{plate:'lab',knob:'glass',art:['notches',460,160],drag:{y:'amount_pct'},rows:[['amount_pct|Amount|xl']]},
 'native-cabinet-filter':{plate:'tolex',knob:'pointer',art:['speaker',300,210],drag:{x:'position_pct'},side:true,rows:[['cabinet_model|Cabinet|d'],['mic_model|Microphone|d'],['position_pct|Position|l','mix_pct|Wet|l']]},
 'native-tone-drive':{plate:'amp',knob:'pointer',art:['tubes',640,130],drag:{y:'drive_db'},rows:[['drive_db|Drive|l','bass_db|Bass|l','mid_db|Middle|l','treble_db|Treble|l','presence_db|Presence|l','output_db|Volume|l'],['mode|Amplifier|d','cabinet_model|Cabinet|d'],['tone_hz|Tone|s','mix_pct|Wet|s','bias_pct|Tape bias|s','speed_ips|Tape speed|s','wow_pct|Flutter|s']]},
 'native-stereo-width':{plate:'field',knob:'cap',art:['field',480,180],drag:{x:'upper_width_pct',y:'lower_width_pct'},rows:[['lower_width_pct|Low|xl','crossover_hz|Split|m','upper_width_pct|High|xl']]},
 // ── drive
 'native-distortion':{plate:'ember',knob:'cap',art:['bend',460,150],drag:{x:'tone_hz',y:'drive_db'},rows:[['drive_db|Drive|xl','tone_hz|Tone|l','mix_pct|Wet|m','output_db|Volume|m']]},
 'native-clip-distortion':{plate:'blood',knob:'metal',art:['clipper',600,170],drag:{x:'symmetry_pct',y:'drive_pct'},rows:[['input_gain_db|Input|m','drive_pct|Drive|xl','symmetry_pct|Symmetry|l','mix_pct|Wet|m','output_gain_db|Output|m'],['tone_hz|Tone|s','clip_filter_hz|Filter|s','post_lp_hz|Low pass|s','high_shelf_hz|Shelf|s','high_shelf_gain_db|Shelf gain|s']]},
 'native-bitcrusher':{plate:'pixel',knob:'cap',art:['blocks',560,160],drag:{x:'downsample',y:'bit_depth',down:true},rows:[['downsample|Crush|xl','bit_depth|Bits|xl','clipper_pct|Clipper|m','fidelity_db|Fidelity|m'],['input_db|Input|s','smoothing|Smoothing|b','output_db|Output|s','mix_pct|Wet|s']]},
 // ── the whole sound
 'native-vocoder':{plate:'robot',knob:'glass',art:['robot',500,170],drag:{x:'carrier_hz',y:'mix_pct'},rows:[['carrier_hz|Pitch|xl','shape|Wave|b','release_ms|Release|l'],['sibilance_pct|Consonants|m','mix_pct|Wet|m']]},
 'native-wahwah':{plate:'pedal',knob:'pointer',art:['pedal',420,180],drag:{x:'rate_hz',y:'depth_pct'},rows:[['rate_hz|Speed|l','depth_pct|Depth|l','resonance|Resonance|l'],['offset_pct|Position|m','mix_pct|Wet|m']]},
 'native-fadein':{plate:'dawn',knob:'metal',art:['fadein',480,150],drag:{x:'duration_sec'},rows:[['duration_sec|Length|xl']]},
 'native-fadeout':{plate:'night',knob:'metal',art:['fadeout',480,150],drag:{x:'duration_sec',left:true},rows:[['duration_sec|Length|xl']]},
 'native-normalize':{plate:'chalk',knob:'cap',art:['peaks',480,160],drag:{y:'target_db'},rows:[['target_db|Peak|xl','remove_dc|Centre the wave|w']]},
 'native-reverse':{plate:'mirror',knob:'cap',art:['mirror',480,160],rows:[['enabled|Reverse|w']]},
 // ── movement
 'native-chorus':{plate:'sea',knob:'glass',art:['voices',460,160],drag:{x:'rate_hz',y:'depth_pct'},rows:[['depth_pct|Depth|l','rate_hz|Speed|l','spread_deg|Spread|l','mix_pct|Wet|l']]},
 'native-advanced-chorus':{plate:'orchid',knob:'metal',art:['ribbon',500,150],drag:{x:'rate_hz',y:'depth_pct'},rows:[['depth_pct|Depth|xl','rate_hz|Speed|l','bass_db|Bass|m','treble_db|Treble|m','mix_pct|Wet|l']]},
 'native-phaser':{plate:'tangerine',knob:'metal',art:['sweep',520,160],drag:{x:'centre_hz',y:'feedback_pct'},rows:[['rate_hz|Speed|xl','depth_oct|Depth|l','centre_hz|Centre|l','feedback_pct|Feedback|l','mix_pct|Wet|m']]},
 'native-tremolo':{plate:'sway',knob:'cap',art:['sway',460,150],drag:{x:'rate_hz',y:'depth_pct'},rows:[['rate_hz|Speed|l','depth_pct|Depth|l','stereo_deg|Left / right|l'],['shape|Shape|b']]},
 'native-phase-tremolo':{plate:'pump',knob:'glass',art:['duck',440,150],drag:{x:'phase_deg',y:'depth_pct'},rows:[['depth_pct|Amount|xl','rate_hz|Speed|l','phase_deg|Phase|l']]},
 'native-envelope-filter':{plate:'moss',knob:'cap',art:['mouth',600,170],drag:{x:'frequency_hz',y:'resonance'},rows:[['filter_mode|Filter|b','polarity|Direction|b'],['frequency_hz|Cutoff|xl','resonance|Resonance|l','sensitivity_pct|Sensitivity|l','drive_db|Drive|m','release_ms|Release|m'],['depth_pct|LFO depth|m','rate_hz|LFO speed|m','output_db|Volume|m','mix_pct|Wet|m']]}
};
/** Effects known by what they consist of: several gains at fixed frequencies, bands with a threshold, a chain of sections. */
export const SHAPES={
 faders:{plate:'graphic',knob:'cap',art:['hills',520,130]},
 bands:{plate:'ott',knob:'glass',art:['columns',600,180]},
 eq:{plate:'graph',knob:'glass',art:['eq',640,240]},
 rack:{plate:'rack',knob:'cap'},
 plain:{plate:'slate',knob:'cap'}
};
/** The sections of the multi-effect, by the word their settings start with. */
export const SECTIONS={
 comp:{art:['squash',420,140],drag:{x:'threshold_db',y:'ratio',down:true},rows:[['threshold_db|Threshold|l','ratio|Ratio|l','attack_ms|Attack|m','release_ms|Release|m','makeup_db|Gain|m','mix_pct|Wet|m']]},
 gate:{art:['squash',420,140],drag:{x:'threshold_db'},rows:[['threshold_db|Threshold|l','ratio|Ratio|l','attack_ms|Attack|m','release_ms|Release|m','hysteresis_db|Close|m','mix_pct|Wet|m']]},
 deess:{art:['sparkle',420,140],drag:{x:'frequency_hz'},rows:[['threshold_db|Threshold|l','frequency_hz|Frequency|l','mix_pct|Wet|m']],as:{tune_hz:'frequency_hz',harmonics_pct:'threshold_db'}},
 sat:{art:['bend',420,140],drag:{y:'amount_pct'},rows:[['amount_pct|Drive|xl','mix_pct|Wet|m']],as:{drive_db:'amount_pct'}},
 delay:{art:['taps',420,140],drag:{x:'time_ms',y:'feedback_pct'},rows:[['time_ms|Time|l','feedback_pct|Feedback|l','tone_hz|Tone|m','amount_pct|Amount|m','mix_pct|Wet|m']]},
 reverb:{art:['room',420,150],drag:{x:'decay_pct',y:'mix_pct'},rows:[['decay_pct|Decay|l','predelay_ms|Pre-delay|m','width_pct|Width|m','high_cut_hz|High cut|m','mix_pct|Wet|l']],as:{size_pct:'decay_pct'}},
 dim:{art:['voices',420,140],drag:{x:'rate_hz',y:'depth_pct'},rows:[['rate_hz|Speed|l','depth_pct|Depth|l','feedback_pct|Feedback|m','width_pct|Width|m','mix_pct|Wet|m']],as:{spread_deg:'width_pct'}}
};
SECTIONS.comp2=SECTIONS.comp;

export const typeOf=plugin=>String(plugin?.type_id??plugin?.typeId??plugin?.type??plugin?.pluginKey??'').toLowerCase();
/** Freestyle's own effects describe their settings in real units; every other plug-in brings its own window. The EQ has its own editor. */
export const hasFace=plugin=>{const type=typeOf(plugin);return type==='tuun'||type.startsWith('native-')&&type!=='native-eq';};
export const slug=text=>String(text||'').toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_|_$/g,'');

// ── a setting's position on its knob
const logScaled=({min,max})=>min>0&&max/min>=40;
export function turnOf(control,value){const {min,max}=control,at=clamp(Number(value),min,max);return!(max>min)?0:logScaled(control)?Math.log(at/min)/Math.log(max/min):(at-min)/(max-min);}
export function valueAt(control,turn){
 const {min,max}=control,at=clamp(turn),raw=logScaled(control)?min*(max/min)**at:min+(max-min)*at,step=Number(control.step);
 return step>0?clamp(Number((min+Math.round((raw-min)/step)*step).toFixed(6)),min,max):raw;
}
/** Settings with a middle: their ring starts there. */
export const middleOf=control=>control.min<0&&control.max>0?turnOf(control,0):0;
export const isChoice=control=>control.form==='physical'&&!control.unit&&Number(control.step)===1&&control.max-control.min<=24;
export const isSwitch=control=>isChoice(control)&&control.max-control.min===1;
export function shortValue(control,value){
 const unit=String(control.unit||''),number=Number(value),sign=number>0&&control.min<0?'+':'';if(!Number.isFinite(number))return'';if(control.form!=='physical')return`${Math.round(number*100)} %`;
 if(/^hz$/i.test(unit))return number>=1000?`${Number((number/1000).toFixed(number>=10000?1:2))} kHz`:`${Number(number.toFixed(number<10?2:0))} Hz`;
 if(/^ms$/i.test(unit))return number>=1000?`${Number((number/1000).toFixed(2))} s`:`${Number(number.toFixed(number<10?1:0))} ms`;
 if(/^db$/i.test(unit))return`${sign}${number.toFixed(1)} dB`;if(unit===':1')return`${Number(number.toFixed(1))} : 1`;if(unit==='%')return`${sign}${Math.round(number)} %`;if(unit==='deg')return`${Math.round(number)}°`;
 return`${sign}${Number(number.toFixed(2))}${unit&&!/^q$/i.test(unit)?` ${unit}`:''}`;
}

// ── Autotune reports 0…1; these are its words and stops
const half=value=>{const low=Math.floor(value),rest=value-low;return rest===.5?low+low%2:Math.round(value);};
const TUNER={key:NOTE_NAMES,scale:['Chromatic','Major','Minor'],vocal_range:['Soprano','Alto / Tenor','Baritone / Bass','High Mid','Bass'],retune_speed:value=>`${Number((400*value**2.5).toFixed(value>.5?0:1))} ms`,reference_pitch:value=>`${Number((400+80*value).toFixed(1))} Hz`};
export const tunerWords=id=>Array.isArray(TUNER[id])?TUNER[id]:null;
export const tunerIndex=(id,value)=>half(clamp(value)*(TUNER[id].length-1));
export function tunerText(id,value){const words=TUNER[id];return!words||!Number.isFinite(value)?null:typeof words==='function'?words(value):words[tunerIndex(id,value)];}
const SCALE_NOTES={Major:[0,2,4,5,7,9,11],Minor:[0,2,3,5,7,8,10]};
/** The notes Autotune pulls to, as pitch classes. */
export function scaleNotes(key,scale){const steps=SCALE_NOTES[scale];return new Set(steps?steps.map(step=>(step+key)%12):Array.from({length:12},(_,i)=>i));}

// ── which controls go where
const parse=spec=>{const [id,label,size]=spec.split('|');return{id,label,size};};
/** Settings the face names, in its rows; the others in rows of six below. */
export function placeControls(face,items){
 const left=new Map(items.map(item=>[item.id,item]));for(const id of face.hide||[])left.delete(id);
 const rows=(face.rows||[]).map(row=>row.map(spec=>{const cell=parse(spec),item=left.get(cell.id);if(!item)return null;left.delete(cell.id);return{...cell,item};}).filter(Boolean)).filter(row=>row.length),more=[...left.values()].map(item=>({id:item.id,item,label:item.name,size:isSwitch(item.control)?'w':isChoice(item.control)?'d':'s'}));
 more.sort((a,b)=>'dws'.indexOf(a.size)-'dws'.indexOf(b.size));while(more.length)rows.push(more.splice(0,6));return rows;
}
/** The parts a set of settings makes: {kind, faders, bands, crossovers, sections, rest}. */
export function partsOf(type,items){
 items=items.filter(item=>!/^order_/.test(item.id));if(Object.hasOwn(FACES,type))return{kind:'face',rest:items};
 const faders=items.filter(item=>/^gain_\d+_db$/.test(item.id)).sort((a,b)=>parseInt(a.id.slice(5),10)-parseInt(b.id.slice(5),10));if(faders.length>2)return{kind:'faders',faders,rest:items.filter(item=>!faders.includes(item))};
 const bands=new Map();for(const item of items){const hit=/^band_(\d+)_(\w+)$/.exec(item.id);if(hit){const index=Number(hit[1]);if(!bands.has(index))bands.set(index,{index,fields:new Map()});bands.get(index).fields.set(hit[2],item);}}
 const list=[...bands.values()].sort((a,b)=>a.index-b.index);
 if(list.length>1&&list.every(band=>band.fields.has('threshold_db'))){const used=new Set(list.flatMap(band=>[...band.fields.values()])),crossovers=items.filter(item=>/^crossover_/.test(item.id)).sort((a,b)=>a.control.value-b.control.value);return{kind:'bands',bands:list,crossovers,rest:items.filter(item=>!used.has(item)&&!crossovers.includes(item))};}
 if(list.length>1&&list.every(band=>band.fields.has('frequency_hz')&&band.fields.has('gain_db'))){const used=new Set(list.flatMap(band=>[...band.fields.values()]));return{kind:'eq',bands:list,rest:items.filter(item=>!used.has(item))};}
 const switches=items.filter(item=>/^[a-z0-9]+_enabled$/.test(item.id));
 if(switches.length>2){const used=new Set(),sections=switches.map(item=>{const key=item.id.slice(0,-8),own=items.filter(other=>other!==item&&other.id.startsWith(`${key}_`));own.push(item);for(const one of own)used.add(one);return{key,label:item.name.replace(/\s+(on|enabled)$/i,''),power:item,items:own.filter(one=>one!==item).map(one=>({...one,id:one.id.slice(key.length+1)}))};});return{kind:'rack',sections,rest:items.filter(item=>!used.has(item))};}
 return{kind:'plain',rest:items};
}
/** Bands nobody has touched all rest at 1 kHz: they are drawn side by side, and begin there when they are switched on. */
export function restingHz(band,count,read){
 const at=name=>{const item=band.fields.get(name);return item?read(item):NaN;};return band.fields.has('enabled')&&at('enabled')<.5&&at('frequency_hz')===1000&&at('gain_db')===0?Math.round(40*400**(band.index/Math.max(1,count-1))):null;
}
/** What a picture may ask about the settings. `read(item)` gives the value on screen now. */
export function reader(items,read,{as={},faders=[],bands=[],crossovers=[]}={}){
 const byId=new Map(items.map(item=>[item.id,item])),find=id=>byId.get(as[id]||id)||byId.get(id);
 return{
  has:id=>!!find(id),
  at:(id,fallback=0)=>{const item=find(id);return item?turnOf(item.control,read(item)):fallback;},
  value:(id,fallback=0)=>{const item=find(id),value=item?Number(read(item)):NaN;return Number.isFinite(value)?value:fallback;},
  notes:()=>{const key=find('key'),scale=find('scale');return scaleNotes(key?tunerIndex('key',read(key)):0,scale?TUNER.scale[tunerIndex('scale',read(scale))]:'Chromatic');},
  curve:()=>bands.map(band=>{const get=(name,fallback)=>{const item=band.fields.get(name),value=item?Number(read(item)):NaN;return Number.isFinite(value)?value:fallback;};return{on:get('enabled',1)>=.5,hz:restingHz(band,bands.length,item=>Number(read(item)))??get('frequency_hz',1000),gain:get('gain_db',0),q:get('q',1),shape:Math.round(get('shape',0))};}),
  bands:()=>faders.map(item=>({at:turnOf(item.control,read(item))})),
  ranges:()=>{const edges=[0,...crossovers.map(item=>clamp(Math.log(clamp(Number(read(item)),20,20000)/20)/Math.log(1000))),1],even=edges.length!==bands.length+1;return bands.map((band,i)=>{const field=name=>band.fields.get(name),threshold=field('threshold_db'),ratio=field('ratio');return{from:even?i/bands.length:edges[i],to:even?(i+1)/bands.length:edges[i+1],threshold:threshold?turnOf(threshold.control,read(threshold)):1,ratio:ratio?Number(read(ratio)):1,name:bandName(i,bands.length)};});}
 };
}
export const bandName=(index,count)=>(count===3?['Low','Mid','High']:count===4?['Low','Low mid','High mid','High']:[])[index]||`Band ${index+1}`;
