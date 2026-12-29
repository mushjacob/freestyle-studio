/** The arpeggiator's fixed chords and scales: name in a saved channel, name in the menu, semitones above the note played.
 * `null` is a line in the menu. */
const table=rows=>Object.freeze(rows.map(row=>row&&Object.freeze([row[0],row[1],Object.freeze(row[2].split(' ').map(Number))])));
export const ARP_CHORDS=table([
 ['major','Major','0 4 7'],['sus2','sus2','0 2 7'],['sus4','sus4','0 5 7'],['majb5','Majb5','0 4 6'],['minor','minor','0 3 7'],['mb5','mb5','0 3 6'],
 ['aug','aug','0 4 8'],['augsus4','augsus4','0 5 8'],['tri','tri','0 3 6 9'],null,['6','6','0 4 7 9'],['6sus4','6sus4','0 5 7 9'],
 ['6add9','6add9','0 4 7 9 14'],['m6','m6','0 3 7 9'],['m6add9','m6add9','0 3 7 9 14'],null,['7','7','0 4 7 10'],['7sus4','7sus4','0 5 7 10'],
 ['7#5','7#5','0 4 8 10'],['7b5','7b5','0 4 6 10'],['7#9','7#9','0 4 7 10 15'],['7b9','7b9','0 4 7 10 13'],['7#5#9','7#5#9','0 4 8 10 15'],
 ['7#5b9','7#5b9','0 4 8 10 13'],['7b5b9','7b5b9','0 4 6 10 13'],['7add11','7add11','0 4 7 10 17'],['7add13','7add13','0 4 7 10 21'],
 ['7#11','7#11','0 4 7 10 18'],['maj7','Maj7','0 4 7 11'],['maj7b5','Maj7b5','0 4 6 11'],['maj7#5','Maj7#5','0 4 8 11'],
 ['maj7#11','Maj7#11','0 4 7 11 18'],['maj7add13','Maj7add13','0 4 7 11 21'],['m7','m7','0 3 7 10'],['m7b5','m7b5','0 3 6 10'],
 ['m7b9','m7b9','0 3 7 10 13'],['m7add11','m7add11','0 3 7 10 17'],['m7add13','m7add13','0 3 7 10 21'],['m-maj7','m-Maj7','0 3 7 11'],
 ['m-maj7add11','m-Maj7add11','0 3 7 11 17'],['m-maj7add13','m-Maj7add13','0 3 7 11 21'],null,['9','9','0 4 7 10 14'],['9sus4','9sus4','0 5 7 10 14'],
 ['add9','add9','0 4 7 14'],['9#5','9#5','0 4 8 10 14'],['9b5','9b5','0 4 6 10 14'],['9#11','9#11','0 4 7 10 14 18'],['9b13','9b13','0 4 7 10 14 20'],
 ['maj9','Maj9','0 4 7 11 14'],['maj9sus4','Maj9sus4','0 5 7 11 14'],['maj9#5','Maj9#5','0 4 8 11 14'],['maj9#11','Maj9#11','0 4 7 11 14 18'],
 ['m9','m9','0 3 7 10 14'],['madd9','madd9','0 3 7 14'],['m9b5','m9b5','0 3 6 10 14'],['m9-maj7','m9-Maj7','0 3 7 11 14'],null,
 ['11','11','0 4 7 10 14 17'],['11b9','11b9','0 4 7 10 13 17'],['maj11','Maj11','0 4 7 11 14 17'],['m11','m11','0 3 7 10 14 17'],
 ['m-maj11','m-Maj11','0 3 7 11 14 17'],null,['13','13','0 4 7 10 14 21'],['13#9','13#9','0 4 7 10 15 21'],['13b9','13b9','0 4 7 10 13 21'],
 ['13b5b9','13b5b9','0 4 6 10 13 21'],['maj13','Maj13','0 4 7 11 14 21'],['m13','m13','0 3 7 10 14 21'],['m-maj13','m-Maj13','0 3 7 11 14 21']
]);
export const ARP_SCALES=table([
 ['scale_major','Major','0 2 4 5 7 9 11'],['scale_major_pentatonic','Major pentatonic','0 2 4 7 9'],
 ['scale_major_bebop','Major bebop','0 2 4 5 7 8 9 11'],['scale_minor_harmonic','Minor Harmonic','0 2 3 5 7 8 11'],
 ['scale_minor_melodic','Minor Melodic','0 2 3 5 7 9 11'],['scale_minor_pentatonic','Minor pentatonic','0 3 5 7 10'],
 ['scale_minor_natural','Minor Natural (Aeolian)','0 2 3 5 7 8 10'],['scale_minor_neapolitan','Minor Neapolitan','0 1 3 5 7 8 11'],
 ['scale_minor_hungarian','Minor Hungarian','0 2 3 6 7 8 11'],['scale_whole_tone','Whole tone','0 2 4 6 8 10'],
 ['scale_diminished','Diminished','0 2 3 5 6 8 9 11'],['scale_dominant_bebop','Dominant bebop','0 2 4 5 7 9 10 11'],
 ['scale_in_sen','In Sen','0 1 5 7 10'],['scale_blues','Blues','0 3 5 6 7 10'],['scale_arabic','Arabic','0 1 4 5 7 8 11'],
 ['scale_enigmatic','Enigmatic','0 1 4 6 8 10 11'],['scale_neapolitan','Neapolitan','0 1 3 5 7 9 11'],['scale_dorian','Dorian','0 2 3 5 7 9 10'],
 ['scale_phrygian','Phrygian','0 1 3 5 7 8 10'],['scale_lydian','Lydian','0 2 4 6 7 9 11'],['scale_mixolydian','Mixolydian','0 2 4 5 7 9 10'],
 ['scale_locrian','Locrian','0 1 3 5 6 8 10']
]);
