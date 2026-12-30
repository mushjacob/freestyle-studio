/** The lists of effects and instruments, ready before anybody asks.
 *
 * What Freestyle answered last is kept in this browser and used at once; a new answer replaces it in the background. On the
 * very first visit the list below stands in for the moment that answer takes. Freestyle still decides what can be added:
 * a row here is only a name to show, and every add is checked there. */
const EFFECTS=[['native-amplify','Amplify','Native'],['auburn_couture','Auburn Sounds Couture','Transient Shaper'],['auburn_graillon_3','Auburn Sounds Graillon 3','Pitch Correction'],['auburn_inner_pitch_2','Auburn Sounds Inner Pitch 2','Pitch Shifter'],['auburn_panagement_2','Auburn Sounds Panagement 2','Spatial + Reverb'],['autotune','AutoTune','Pitch Correction'],['tuun','Autotune','Pitch Correction'],['buster_se','BUSTERse','Dynamics'],['bwb_bbl','BWB BBL','Multi-FX'],['bwb_drum_bus','BWB Drum Bus','Dynamics'],['bwb_hades','BWB HADES',''],['bwb_soft_clipper_3000','BWB Soft Clipper 3000','Clipper'],['bwb_tape_suite','BWB Tape Suite','Saturation'],['bwb_vampire','BWB VAMPIRE',''],['bwb_witch','BWB WITCH',''],['byod','BYOD','Modular Distortion'],['native-pitch','Change Pitch','Native'],['native-chorus','Chorus','Native'],['chow_centaur','ChowCentaur','Distortion'],['chow_tape_model','CHOWTapeModel','Distortion'],['native-clip-distortion','Clip Distortion','Native'],['native-compressor','Compressor','Native'],['dc1a3','DC1A3','Dynamics'],['deelay','Deelay','Delay'],['native-delay','Delay','Native'],['native-distortion','Distortion','Native'],['dragonfly_early_reflections','Dragonfly Early Reflections','Reverb'],['dragonfly_hall_reverb','Dragonfly Hall Reverb','Reverb'],['dragonfly_plate_reverb','Dragonfly Plate Reverb','Reverb'],['dragonfly_room_reverb','Dragonfly Room Reverb','Reverb'],['native-echo','Echo','Native'],['native-effects','Effects','Native'],['native-eq','EQ','Native'],['fabfilter_micro','FabFilter Micro','Filter'],['fabfilter_pro_c_3','FabFilter Pro-C 3','Compressor'],['fabfilter_pro_ds','FabFilter Pro-DS','De-Esser'],['fabfilter_pro_g','FabFilter Pro-G','Gate'],['fabfilter_pro_l_2','FabFilter Pro-L 2','Limiter'],['fabfilter_pro_mb','FabFilter Pro-MB','Multiband Dynamics'],['fabfilter_pro_q_4','FabFilter Pro-Q 4','EQ'],['fabfilter_pro_r_2','FabFilter Pro-R 2','Reverb'],['fabfilter_saturn_2','FabFilter Saturn 2','Distortion'],['fabfilter_simplon','FabFilter Simplon','Filter'],['fabfilter_timeless_3','FabFilter Timeless 3','Delay'],['fabfilter_volcano_3','FabFilter Volcano 3','Filter'],['native-fadein','Fade In','Native'],['native-fadeout','Fade Out','Native'],['freeclip2','Free Clip 2','Distortion'],['freecomp','Free Comp','Dynamics'],['freeconvolve','Free Convolve','Reverb'],['freedelay','Free Delay','Delay'],['freeeq','Free EQ','EQ'],['freegain','Free Gain','Utility'],['freegate','Free Gate','Dynamics'],['freegen','Free Generator','Utility'],['freemeter','Free Meter','Analyzer'],['freereverb','Free Reverb','Reverb'],['freestrip','Free Strip','Channel Strip'],['ivgi2','IVGI2','Distortion'],['krush','Krush','Bitcrusher'],['krush2','Krush2','Bitcrusher'],['native-limiter','Limiter','Native'],['mjucjr','MJUCjr','Dynamics'],['nectar','Nectar 4','Vocal Suite'],['native-normalize','Normalize','Native'],['ott','OTT','Dynamics'],['native-phaser','Phaser','Native'],['native-reverb','Reverb','Native'],['native-reverse','Reverse','Native'],['rough_rider_3','RoughRider3','Dynamics'],['surge_xt_effects','Surge XT Effects','Multi-Effect'],['tal_chorus_lx','TAL-Chorus-LX','Chorus'],['tal_reverb_4','TAL-Reverb-4','Reverb'],['tal_vocoder_2','TAL-Vocoder-2','Vocoder'],['tdr_kotelnikov','TDR Kotelnikov','Dynamics'],['tdr_molotok','TDR Molotok','Dynamics'],['tdr_nova','TDR Nova','EQ'],['tdr_prism','TDR Prism','Analyzer'],['tdr_vos_slickeq','TDR VOS SlickEQ','EQ'],['native-tremolo','Tremolo','Native'],['valhalla_freq_echo','Valhalla Freq Echo','Delay'],['valhalla_space_modulator','Valhalla Space Modulator','Modulation'],['valhalla_supermassive','Valhalla Supermassive','Reverb + Delay'],['valhalla_vintage_verb','ValhallaVintageVerb','Reverb'],['native-vocoder','Vocoder','Native'],['native-wahwah','Wah-Wah','Native']];
const INSTRUMENTS=[['fabfilter_one','FabFilter One','Synthesizer'],['fabfilter_twin_3','FabFilter Twin 3','Synthesizer'],['kontakt_8','Kontakt 8','Sampler'],['labs','LABS','Sampler'],['omnisphere','Omnisphere','Synthesizer'],['serum','Serum','Synthesizer'],['surge_xt','Surge XT','Synthesizer'],['tal_noisemaker','TAL-NoiseMaker','Synthesizer'],['vital','Vital','Synthesizer'],['xpand2','Xpand!2','Workstation']];
const KEY='trashlab-catalog-1:',FRESH_MS=300000;
const memory=new Map(),reading=new Map();
const row=kind=>([id,name,category])=>({id,name,category:category||null,kind,format:id.startsWith('native-')?'native':'vst3',availability:{checked:false,installed:null},...kind==='instrument'?{creatable:true}:{}});
const valid=rows=>Array.isArray(rows)&&rows.length>0&&rows.every(item=>typeof item?.id==='string'&&item.id&&typeof item.name==='string');
const store=()=>{try{return globalThis.localStorage??null;}catch{return null;}};
function remembered(kind){
 if(memory.has(kind))return memory.get(kind);let entry=null;
 try{const saved=JSON.parse(store()?.getItem(KEY+kind)||'null');if(valid(saved?.rows))entry={at:Number(saved.at)||0,rows:saved.rows};}catch{}
 entry||={at:0,rows:(kind==='instrument'?INSTRUMENTS:EFFECTS).map(row(kind)),builtIn:true};memory.set(kind,entry);return entry;
}
/** What the audio engine of this session can play: instrument id → {installed}. A row it does not name will not load. Not kept
 * for the next visit; null (no answer, or none for this host) leaves the rows as the catalog has them. */
let present=null;
export function noteInstalledInstruments(answer){present=answer&&typeof answer==='object'&&!Array.isArray(answer)&&Object.keys(answer).length?new Set(Object.keys(answer).filter(id=>answer[id]?.installed===true)):null;}
export const withInstalled=rows=>present&&Array.isArray(rows)?rows.map(item=>({...item,availability:{checked:true,installed:present.has(item.id)}})):rows;
/** The rows known now. Never waits and never empty. */
export const catalogNow=kind=>{const rows=structuredClone(remembered(kind).rows);return kind==='instrument'?withInstalled(rows):rows;};
export const catalogFresh=(kind,now=Date.now())=>now-remembered(kind).at<FRESH_MS;
export function rememberCatalog(kind,rows,now=Date.now()){
 if(!valid(rows))return rows;const entry={at:now,rows:structuredClone(rows)};memory.set(kind,entry);
 try{store()?.setItem(KEY+kind,JSON.stringify(entry));}catch{}return rows;
}
/** Ask Freestyle again unless the last answer is fresh; callers at the same time share one request. */
export function refreshCatalog(kind,read,{force=false}={}){
 if(!force&&catalogFresh(kind))return Promise.resolve(catalogNow(kind));
 if(!reading.has(kind))reading.set(kind,Promise.resolve().then(read).then(rows=>rememberCatalog(kind,rows)).finally(()=>reading.delete(kind)));
 return reading.get(kind);
}
export function forgetCatalogs(){memory.clear();reading.clear();present=null;}
