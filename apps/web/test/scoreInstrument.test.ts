import { describe, expect, it } from 'vitest';
import { forInstrument } from '../src/lib/score.ts';

const key = (root: string, mode: 'major' | 'minor') => ({ root, mode, label: `${root} ${mode}`, index: 0, margin: 0 });
const note = (pitch: number) => ({ pitch, start: 0, end: 1, velocity: 1 });

describe('Outros written for an instrument', () => {
  it('writes a B♭ trumpet a tone up: D major becomes E major, chords follow', () => {
    const out = forInstrument([note(62)], { key: key('D', 'major'), chords: [{ start: 0, end: 1, raw: 'D:maj', label: 'D' }, { start: 1, end: 2, raw: 'N', label: 'N' }] }, 'trompete');
    expect(out.notes[0]!.pitch).toBe(64);
    expect(out.analysis!.key.root).toBe('E');
    expect(out.analysis!.chords.map((c) => c.raw)).toEqual(['E:maj', 'N']);
    expect(out.clef).toBe('treble');
  });
  it('writes an E♭ alto sax a major sixth up, minor keys included', () => {
    const out = forInstrument([note(59)], { key: key('B', 'minor'), chords: [{ start: 0, end: 1, raw: 'B:min7', label: 'Bm7' }] }, 'saxAlto');
    expect(out.notes[0]!.pitch).toBe(68);
    expect(out.analysis!.key.root).toBe('G#');
    expect(out.analysis!.chords[0]!.raw).toBe('G#:min7');
  });
  it('keeps concert pitch with no instrument and picks the clef from the notes', () => {
    expect(forInstrument([note(40), note(45), note(50)], undefined, undefined)).toEqual({ notes: [note(40), note(45), note(50)], analysis: undefined, clef: 'bass' });
    expect(forInstrument([note(72)], undefined, undefined).clef).toBe('treble');
    expect(forInstrument([note(72)], undefined, 'trombone').clef).toBe('bass');
  });
});
