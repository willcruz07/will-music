import { spellNote } from '../lib/chordTheory.ts';
import { SCALE_LIBRARY, spellScale, type ScaleId } from './theory.ts';
import type { StudyNote, StudyScore } from './notation.ts';

const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const;
type Step = (typeof LETTERS)[number];

/** Scale degree `k` (may pass the octave or go below the root) as a written note, root in octave 4 of the treble clef. */
const degreeNote = (names: string[], k: number, type: StudyNote['type'], dot = false): StudyNote => {
  const n = names.length;
  const name = names[((k % n) + n) % n]!;
  const rootLetter = LETTERS.indexOf(names[0]![0] as Step);
  const letter = LETTERS.indexOf(name[0] as Step);
  const octave = 4 + Math.floor(k / n) + (letter < rootLetter ? 1 : 0);
  const alter = [...name.slice(1)].reduce((a, c) => a + (c === '#' ? 1 : -1), 0);
  return { step: name[0] as Step, octave, ...(alter ? { alter } : {}), type, ...(dot ? { dot } : {}) };
};

const FILL: Record<number, Pick<StudyNote, 'type' | 'dot'>> = { 2: { type: 'quarter' }, 4: { type: 'half' }, 6: { type: 'half', dot: true }, 8: { type: 'whole' } };

/** Eighth notes split into 4/4 bars, closed by the root held to the end of the last bar. */
const eighthsToBars = (names: string[], degrees: number[], last: number): StudyNote[][] => {
  const fill = FILL[8 - (degrees.length % 8)]!;
  const notes = [...degrees.map((k) => degreeNote(names, k, 'eighth')), degreeNote(names, last, fill.type, fill.dot)];
  const bars: StudyNote[][] = [[]];
  let beats = 0;
  for (const note of notes) {
    if (beats === 4) { bars.push([]); beats = 0; }
    bars.at(-1)!.push(note);
    beats += note.type === 'eighth' ? 0.5 : note.type === 'quarter' ? 1 : note.type === 'half' ? (note.dot ? 3 : 2) : 4;
  }
  return bars;
};

const LETTER_FIFTHS: Record<string, number> = { F: -1, C: 0, G: 1, D: 2, A: 3, E: 4, B: 5 };

/**
 * Key signature of the tonic's own key (G → one sharp), major or minor by the scale's third; the scale's other notes
 * then show as accidentals against it. Keys past 7 accidentals are written without a signature.
 */
export const scaleFifths = (root: string, id: ScaleId): number => {
  const steps: readonly number[] = SCALE_LIBRARY[id].steps;
  const key = steps.includes(3) && !steps.includes(4) ? spellNote(root, 3, 2) : root;
  const fifths = LETTER_FIFTHS[key[0]!]! + 7 * [...key.slice(1)].reduce((a, c) => a + (c === '#' ? 1 : -1), 0);
  return Math.abs(fifths) > 7 ? 0 : fifths;
};

const treble = (title: string, subtitle: string, fifths: number, bpm: number, measures: StudyNote[][]): StudyScore => ({ title, subtitle, bpm, meter: [4, 4], fifths, parts: [{ name: 'Clave de sol', clef: 'treble', measures }] });

/**
 * Two written examples for any scale, always in the treble clef: the run up and down (execution) and a short use of it,
 * in thirds and then a phrase that leans on the note below the root before resolving (application).
 */
export const scaleScores = (root: string, id: ScaleId): { run: StudyScore; use: StudyScore } => {
  const names = spellScale(root, id);
  const name = `${SCALE_LIBRARY[id].name} de ${root}`;
  const fifths = scaleFifths(root, id);
  const n = names.length;
  const up = Array.from({ length: n + 1 }, (_, k) => k);
  const down = Array.from({ length: n - 1 }, (_, k) => n - 1 - k);
  const thirds = Array.from({ length: n }, (_, k) => [k, k + 2]).flat();
  const q = (k: number) => degreeNote(names, k, 'quarter');
  const phrase: StudyNote[][] = [[q(0), q(2), q(4), q(3)], [q(2), q(1), q(-1), q(0)], [degreeNote(names, 0, 'whole')]];
  return {
    run: treble(name, 'Subindo e descendo', fifths, 80, eighthsToBars(names, [...up, ...down], 0)),
    use: treble(name, 'Terças e frase com resolução', fifths, 72, [...eighthsToBars(names, thirds, n), ...phrase]),
  };
};
