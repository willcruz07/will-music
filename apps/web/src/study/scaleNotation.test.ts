import { expect, test } from 'vitest';
import { KEYS } from '../lib/chordTheory.ts';
import { notationExample } from './notation.ts';
import { scaleFifths, scaleScores } from './scaleNotation.ts';
import { SCALE_LIBRARY, type ScaleId } from './theory.ts';

test('every scale in every key writes full 4/4 bars in the treble clef', () => {
  for (const id of Object.keys(SCALE_LIBRARY) as ScaleId[]) for (const key of KEYS) {
    const { run, use } = scaleScores(key, id);
    for (const s of [run, use]) { expect(s.parts.every((p) => p.clef === 'treble')).toBe(true); expect(() => notationExample(s)).not.toThrow(); }
  }
  const c = scaleScores('C', 'major').run.parts[0]!.measures.flat().map((n) => `${n.step}${n.octave}`);
  expect(c.slice(0, 8)).toEqual(['C4', 'D4', 'E4', 'F4', 'G4', 'A4', 'B4', 'C5']);
  const a = scaleScores('A', 'harmonicMinor').use.parts[0]!.measures.flat().at(-3)!;
  expect([a.step, a.octave, a.alter]).toEqual(['G', 4, 1]);
  expect([scaleFifths('G', 'major'), scaleFifths('G', 'mixolydian'), scaleFifths('E', 'minor'), scaleFifths('D', 'dorian'), scaleFifths('Bb', 'major'), scaleFifths('C', 'harmonicMinor'), scaleFifths('C', 'wholeTone')]).toEqual([1, 1, 1, -1, -2, -3, 0]);
  expect(scaleScores('D', 'major').run.title).toBe('Maior (jônio) de D');
  expect(notationExample(scaleScores('G', 'major').run).xml).toContain('<fifths>1</fifths>');
  expect(scaleScores('D', 'major').run.parts[0]!.measures[0]![0]!.step).toBe('D');
});
