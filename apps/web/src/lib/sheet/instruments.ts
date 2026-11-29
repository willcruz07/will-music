import type { Clef, SheetSound } from './model.ts';

/**
 * Instruments a single-staff score can be written for. `transpose` is how far the sound is from the written note,
 * in semitones (a B♭ trumpet sounds a tone below what it reads: −2), with the matching letter steps for MusicXML.
 * `program` is the General MIDI sound (1-based) the player's SoundFont uses.
 */
export const INSTRUMENTS = {
  voz: { name: 'Voz', group: 'Voz e cordas', clef: 'treble', program: 54, transpose: 0, diatonic: 0, sound: 'melody' },
  violino: { name: 'Violino', group: 'Voz e cordas', clef: 'treble', program: 41, transpose: 0, diatonic: 0, sound: 'melody' },
  violoncelo: { name: 'Violoncelo', group: 'Voz e cordas', clef: 'bass', program: 43, transpose: 0, diatonic: 0, sound: 'melody' },
  violao: { name: 'Violão / guitarra', group: 'Voz e cordas', clef: 'treble', program: 25, transpose: -12, diatonic: -7, sound: 'guitar' },
  baixo: { name: 'Baixo', group: 'Voz e cordas', clef: 'bass', program: 34, transpose: -12, diatonic: -7, sound: 'bass' },
  pianoMelodia: { name: 'Piano (uma pauta)', group: 'Voz e cordas', clef: 'treble', program: 1, transpose: 0, diatonic: 0, sound: 'piano' },
  flauta: { name: 'Flauta', group: 'Madeiras', clef: 'treble', program: 74, transpose: 0, diatonic: 0, sound: 'melody' },
  clarinete: { name: 'Clarinete em Si♭', group: 'Madeiras', clef: 'treble', program: 72, transpose: -2, diatonic: -1, sound: 'melody' },
  saxSoprano: { name: 'Sax soprano (Si♭)', group: 'Madeiras', clef: 'treble', program: 65, transpose: -2, diatonic: -1, sound: 'melody' },
  saxAlto: { name: 'Sax alto (Mi♭)', group: 'Madeiras', clef: 'treble', program: 66, transpose: -9, diatonic: -5, sound: 'melody' },
  saxTenor: { name: 'Sax tenor (Si♭)', group: 'Madeiras', clef: 'treble', program: 67, transpose: -14, diatonic: -8, sound: 'melody' },
  saxBaritono: { name: 'Sax barítono (Mi♭)', group: 'Madeiras', clef: 'treble', program: 68, transpose: -21, diatonic: -12, sound: 'melody' },
  trompete: { name: 'Trompete em Si♭', group: 'Metais', clef: 'treble', program: 57, transpose: -2, diatonic: -1, sound: 'melody' },
  trompa: { name: 'Trompa em Fá', group: 'Metais', clef: 'treble', program: 61, transpose: -7, diatonic: -4, sound: 'melody' },
  trombone: { name: 'Trombone', group: 'Metais', clef: 'bass', program: 58, transpose: 0, diatonic: 0, sound: 'melody' },
} satisfies Record<string, { name: string; group: string; clef: Clef; program: number; transpose: number; diatonic: number; sound: SheetSound }>;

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
