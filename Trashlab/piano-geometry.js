// One geometry contract for piano rendering, hit testing and gesture previews.
export const PIANO_DEFAULT_BAR_WIDTH=318;
export const PIANO_ROW_HEIGHT=10;
// Trashlab: a 58 px keyboard and a 12 px gap before bar 1; notes fill their row.
export const PIANO_KEY_WIDTH=70;
export const PIANO_NOTE_HEIGHT=10;
export const PIANO_NOTE_INSET=0;
export const PIANO_RULER_HEIGHT=48;
export const PIANO_PITCH_COUNT=128;
// Round 24: FL's taller velocity lane (stems use most of it, under the "Control ▸ Velocity" header).
export const PIANO_VELOCITY_PANEL_HEIGHT=150;
export const PIANO_VELOCITY_RANGE=128;
const validRowHeight=value=>{if(typeof value!=='number'||!Number.isFinite(value)||value<=0)throw new RangeError('Piano row height must be a finite positive number.');return value;};
export const pianoNoteTop=(pitch,rowHeight=PIANO_ROW_HEIGHT)=>(PIANO_PITCH_COUNT-1-pitch)*validRowHeight(rowHeight)+PIANO_NOTE_INSET;
export function applyPianoGeometry(element,{rowHeight=PIANO_ROW_HEIGHT}={}){
 rowHeight=validRowHeight(rowHeight);
 for(const [name,value]of Object.entries({'row-height':rowHeight,'key-width':PIANO_KEY_WIDTH,'note-height':rowHeight,'ruler-height':PIANO_RULER_HEIGHT,'velocity-panel-height':PIANO_VELOCITY_PANEL_HEIGHT}))element.style.setProperty(`--piano-${name}`,`${value}px`);
}
