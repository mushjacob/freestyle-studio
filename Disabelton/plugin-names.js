/** The name shown for a plug-in, decided in one place.
 *
 * Freestyle sends a name with each loaded plug-in. For its own vocal tuner that is still the internal product name, so
 * the type id decides here: whichever list, window, menu or message shows it, it reads "Autotune". Everything else keeps
 * the name it came with. */
const SHOWN=new Map([['tuun','Autotune']]);
const typeOf=plugin=>String(plugin?.type_id??plugin?.typeId??plugin?.type??'').trim();
export function pluginDisplayName(plugin,fallback='Cloud plugin'){
 const type=typeOf(plugin);
 return SHOWN.get(type.toLowerCase())||plugin?.name||plugin?.label||plugin?.plugin_name||type||fallback;
}
