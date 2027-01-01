/** A change that worked is already on the screen: it needs no message in the way. Such texts go to the hint line. Only what
 * clearly says that something worked, runs or was switched counts; everything else is shown, so a failure is never hidden. */
const problem=/\b(not|cannot|can['’]t|could ?n['’]t|unable|un(?:available|confirmed|certain|supported|known)|fail\w*|error|refused|rejected|denied|lost|missing|invalid|closed first|no longer|needs?|must|first|again|reload|inspect|check|pending|wait|finish the|stop recording|try|skipped|left in place|fell outside|partly|instead|expired|too (?:long|large|big|many)|older|limit|conflict\w*|elsewhere|cancelled|only|nothing (?:was|were|is)|was opened|was closed|before the \w+ (?:was|were))\b/i;
const worked=/\b(saved|uploaded|added|pasted|cut|copied|deleted|removed|cleared|created|imported|exported|inserted|confirmed|duplicated|sliced|split|undone|redone|moved|cloned|quantized|transposed|selected|linked|muted|unmuted|grouped|ungrouped|replaced|converted|restored|stopped|applied|reverted|renamed|updated|recorded|arranged|dumped|now plays|already (?:plays|in)|ready|bypassed|enabled|loaded|acknowledged|shown|hidden|reset|placed|unchanged)\b/i;
const running=/(…|\.\.\.)$/,step=/^(undo|redo): /i,set=/^recording (?:into|midi on)\b|^set the (?:fades?|length|pan|volume|mix)\b/i,switched=/(\bon|\boff)(\s*\([^)]*\))?\.?$|^(snap|piano snap|preview notes|edit mode|mixer|count-in|launch quantization|nudge value|channel group|recording filter): |tool selected\.?$|^(song|pattern) mode\b|^new pattern\b/i;
/** A value that is on the screen already, where it was set. */
const value=/^(?:tempo [\d.,]+ bpm|grid \S+(?: \S+)?|region gain [−+-]?[\d.,∞]+ db|track height [\d.]+%.*|waveform zoom ×[\d.]+|project key: .+|navigation snapshot \d+ stored.*|midi take ended|.+ has key focus)\.?$/i;
export function isConfirmation(message){
 const text=String(message??'').trim();if(!text||text.length>240)return false;
 if(/^(?:there is )?no(?:thing)?\b.*\bto (?:undo|redo)\.?$/i.test(text))return true;
 if(step.test(text)&&!/\bnot\b|fail|refus|uncertain|resync/i.test(text))return true;
 // Names of tracks and sounds can hold any word: what is in quotes does not count.
 const said=text.replace(/“[^”]*”/g,'');
 if(problem.test(said))return false;
 return value.test(said)||running.test(said)||set.test(said)||switched.test(said)||worked.test(said);
}
