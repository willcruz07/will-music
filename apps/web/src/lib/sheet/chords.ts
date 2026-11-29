import { CHORD_TYPES, spellChordTones } from '../chordTheory.ts';
import { type NotePitch, spellMidi, STEPS, type Step } from './model.ts';

const SEMITONE: Record<Step, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const ROOT_PC: Record<string, number> = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11 };

/**
 * A chord (root + one of the library's kinds) as stacked written notes, root position: from the root in octave 4 on a
 * treble staff, octave 3 on a bass staff. Notes keep the chord's spelling (G7 has F, not E#); a double accidental,
 * which the editor cannot write, falls back to the plain note of the same sound.
 */
export const chordPitches = (root: string, suffix: string, bassStaff = false): NotePitch[] => {
  const type = CHORD_TYPES.find((t) => t.suffix === suffix);
  const pc = ROOT_PC[root];
  if (!type || pc === undefined) return [];
  const base = (bassStaff ? 4 : 5) * 12 + pc;
  const names = spellChordTones(root, type.intervals, suffix === '°7');
  return type.intervals.map((interval, i) => {
    const midi = base + interval;
    const name = names[i]!;
    const step = name[0] as Step;
    const alter = [...name.slice(1)].reduce((a, c) => a + (c === '#' ? 1 : -1), 0);
    if (Math.abs(alter) > 1 || !STEPS.includes(step)) return spellMidi(midi, alter < 0);
    return { step, alter: alter as -1 | 0 | 1, octave: (midi - SEMITONE[step] - alter) / 12 - 1 };
  });
};
