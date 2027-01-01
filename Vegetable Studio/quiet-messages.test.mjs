import test from 'node:test';
import assert from 'node:assert/strict';
import {isConfirmation} from './quiet-messages.js';

test('what worked, runs or was switched stays out of the way',()=>{
 for(const text of ['Playlist clips pasted.','Automation clip deleted in Freestyle.','Plugin parameter updated in Freestyle.','Undo: Mix – Compressor','Redo: Slice clip','Adding a channel in Freestyle…','Uploading kick.wav to the Channel Rack…',
  'Project snapshot saved in Freestyle.','Autotune: mix 0% in Freestyle. Saved.','Effects: bypassed in Freestyle.','New pattern. Add steps or draw notes.','Copied 3 Playlist clips.','Snap: None','Song mode · Playlist arrangement','Catch Playhead on','Tempo 97 BPM','Tempo 97.5 BPM','Grid 1/16','Region Gain -3.5 dB','Track height 120%','Waveform zoom ×1.50','Project Key: C major','Navigation snapshot 2 stored (⌥Z back, ⌥⇧Z forward).','MIDI take ended.','Mixer has key focus.','Track inserted.','Saved new version “Do not use”.'])
  assert.equal(isConfirmation(text),true,text);
});

test('a failure, a refusal and a question are always shown',()=>{
 for(const text of ['Not saved — the edit was rolled back.','Freestyle did not keep the take: disk full','The recorded notes could not be saved. Please record them again.','Audio slice saved. The live engine still needs to reload it.','Select Playlist clips first.','Wait for the cloud operation to finish.',
  'HTTP 500','Tempo 97 BPM was not saved.','Region Gain -3 dB could not be saved.','Cannot change the Live tempo.','Something unexpected','The microphone is not available.','Freestyle has not confirmed the new channel score. Reload before adding it again.','Undo: Move clip was not applied','3 clip(s) crossing the range end could not be trimmed and were left in place.','1 audio file saved at the drop position; live loading is unconfirmed for 1. Inspect the saved clips before importing again.',''])
  assert.equal(isConfirmation(text),false,text);
});
test('what did not happen is no confirmation, whatever word it ends with',()=>{
 for(const text of ['Nothing was recorded.','The take ended early, nothing was recorded','Another project was opened before the sound was placed.','The project was closed before the notes were saved.'])assert.equal(isConfirmation(text),false,text);
 assert.equal(isConfirmation('Nothing to undo'),true);
});
