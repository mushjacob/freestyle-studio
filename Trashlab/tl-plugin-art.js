/** Pictures of the plug-ins, the same ones Freestyle's own studio shows. They are linked from the Freestyle site, never
 * copied here. An effect or instrument without a picture gets '' and the caller draws its own. */
const FILES={'auburn_graillon_3':'graillon3.png','autotune':'autotune.png','tuun':'tuun.svg','valhalla_vintage_verb':'options/valhalla_vintage_verb/helmet.svg','byod':'byod.png','chow_centaur':'chow-centaur.png','chow_tape_model':'chow-tape-model.png','nectar':'nectar.png','surge_xt_effects':'surge-xt.png','kontakt_8':'kontakt-8.png','labs':'labs.png','omnisphere':'omnisphere.png','serato_sample':'serato-sample.svg','serum':'serum.png','splice_instrument':'splice-instrument.png','surge_xt':'surge-xt.png','vital':'vital.png','xpand2':'xpand2.svg'};
const FAMILY={'xpand!2':'xpand2.svg','xpand':'xpand2.svg','kontakt':'kontakt-8.png','splice':'splice-instrument.png'};
const ONE_LOGO=new Set(['fabfilter_micro','fabfilter_pro_c_3','fabfilter_pro_ds','fabfilter_pro_g','fabfilter_pro_l_2','fabfilter_pro_mb','fabfilter_pro_q_4','fabfilter_pro_r_2','fabfilter_saturn_2','fabfilter_simplon','fabfilter_timeless_3','fabfilter_volcano_3','fabfilter_one','fabfilter_twin_3']),ICON=new Set(['bwb_bbl','bwb_drum_bus','bwb_hades','bwb_soft_clipper_3000','bwb_tape_suite','bwb_vampire','bwb_witch','bwb_sampler_2','bwb_b12','bwb_missile','bwb_xl']);
/** Address of the picture for a catalog id, or ''. A row's own `iconUrl` wins. */
export function pluginArt(plugin,{location=globalThis.location}={}){
 // A catalog row names its type in `id`; a loaded plug-in has an instance id there and its type elsewhere.
 const ids=(plugin&&typeof plugin==='object'?[plugin.type_id,plugin.typeId,plugin.type,plugin.id]:[plugin]).filter(value=>value!==undefined&&value!==null&&value!=='').map(value=>String(value).toLowerCase()),id=ids.find(value=>FILES[value]||ONE_LOGO.has(value)||ICON.has(value)||FAMILY[value])||'',own=typeof plugin?.iconUrl==='string'?plugin.iconUrl:'';
 const path=/^\/(?!\/)[\w%./-]+$/.test(own)?own:FILES[id]?`/plugin-icons/${FILES[id]}`:ONE_LOGO.has(id)?`/plugin-icons/options/${id}/FabFilter%20Logo.svg`:ICON.has(id)?`/plugin-icons/options/${id}/icon.webp`:FAMILY[id]?`/plugin-icons/${FAMILY[id]}`:'';
 return path&&/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location?.hostname||'')?`https://freestyle.audio${path}`:path;
}
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);
/** An <img> that removes itself when the picture cannot be loaded, so what is under it shows. */
export const pluginArtImage=(plugin,className='tl-plugin-art')=>{const src=pluginArt(plugin);return src?`<img class="${className}" src="${esc(src)}" alt="" draggable="false" decoding="async" loading="lazy">`:'';};
export function watchPluginArt(root){root.addEventListener('error',event=>{if(event.target?.matches?.('img.tl-plugin-art'))event.target.remove();},true);}
