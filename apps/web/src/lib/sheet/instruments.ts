import type { Clef, SheetSound } from './model.ts';

/**
 * Instruments a single-staff score can be written for. `transpose` is how far the sound is from the written note,
 * in semitones (a B♭ trumpet sounds a tone below what it reads: −2), with the matching letter steps for MusicXML.
 * `program` is the General MIDI sound (1-based) the player's SoundFont uses. `range` is the written range (MIDI
 * notes, lowest and highest) a player reads: a sax reads B♭3 to F♯6.
 */
export const INSTRUMENTS = {
  voz: { name: 'Voz', group: 'Voz e cordas', clef: 'treble', program: 54, transpose: 0, diatonic: 0, sound: 'melody', range: [48, 79] },
  violino: { name: 'Violino', group: 'Voz e cordas', clef: 'treble', program: 41, transpose: 0, diatonic: 0, sound: 'melody', range: [55, 100] },
  violoncelo: { name: 'Violoncelo', group: 'Voz e cordas', clef: 'bass', program: 43, transpose: 0, diatonic: 0, sound: 'melody', range: [36, 81] },
  violao: { name: 'Violão / guitarra', group: 'Voz e cordas', clef: 'treble', program: 25, transpose: -12, diatonic: -7, sound: 'guitar', range: [52, 88] },
  baixo: { name: 'Baixo', group: 'Voz e cordas', clef: 'bass', program: 34, transpose: -12, diatonic: -7, sound: 'bass', range: [40, 67] },
  pianoMelodia: { name: 'Piano (uma pauta)', group: 'Voz e cordas', clef: 'treble', program: 1, transpose: 0, diatonic: 0, sound: 'piano', range: [21, 108] },
  flauta: { name: 'Flauta', group: 'Madeiras', clef: 'treble', program: 74, transpose: 0, diatonic: 0, sound: 'melody', range: [60, 96] },
  clarinete: { name: 'Clarinete em Si♭', group: 'Madeiras', clef: 'treble', program: 72, transpose: -2, diatonic: -1, sound: 'melody', range: [52, 96] },
  saxSoprano: { name: 'Sax soprano (Si♭)', group: 'Madeiras', clef: 'treble', program: 65, transpose: -2, diatonic: -1, sound: 'melody', range: [58, 90] },
  saxAlto: { name: 'Sax alto (Mi♭)', group: 'Madeiras', clef: 'treble', program: 66, transpose: -9, diatonic: -5, sound: 'melody', range: [58, 90] },
  saxTenor: { name: 'Sax tenor (Si♭)', group: 'Madeiras', clef: 'treble', program: 67, transpose: -14, diatonic: -8, sound: 'melody', range: [58, 90] },
  saxBaritono: { name: 'Sax barítono (Mi♭)', group: 'Madeiras', clef: 'treble', program: 68, transpose: -21, diatonic: -12, sound: 'melody', range: [58, 90] },
  trompete: { name: 'Trompete em Si♭', group: 'Metais', clef: 'treble', program: 57, transpose: -2, diatonic: -1, sound: 'melody', range: [54, 86] },
  trompa: { name: 'Trompa em Fá', group: 'Metais', clef: 'treble', program: 61, transpose: -7, diatonic: -4, sound: 'melody', range: [42, 84] },
  trombone: { name: 'Trombone', group: 'Metais', clef: 'bass', program: 58, transpose: 0, diatonic: 0, sound: 'melody', range: [40, 77] },
} satisfies Record<string, { name: string; group: string; clef: Clef; program: number; transpose: number; diatonic: number; sound: SheetSound; range: [number, number] }>;

export type InstrumentId = keyof typeof INSTRUMENTS;
export const INSTRUMENT_IDS = Object.keys(INSTRUMENTS) as InstrumentId[];

/**
 * The key written on the instrument's staff for a song in `concertFifths` (D major, 2♯, on a B♭ trumpet → E major,
 * 4♯). Past seven accidentals the enharmonic key is used (C♯ → D♭).
 */
export const writtenFifths = (concertFifths: number, id: InstrumentId | undefined): number => {
  const t = id ? INSTRUMENTS[id].transpose : 0;
  let shift = (((-t * 7) % 12) + 12) % 12;
  if (shift > 6) shift -= 12;
  let fifths = concertFifths + shift;
  if (fifths > 7) fifths -= 12;
  if (fifths < -7) fifths += 12;
  return fifths;
};

/** Semitones to add to a sounding pitch (a MIDI keyboard) to get the note written for the instrument. */
export const writtenOffset = (id: InstrumentId | undefined): number => (id ? -INSTRUMENTS[id].transpose : 0);
