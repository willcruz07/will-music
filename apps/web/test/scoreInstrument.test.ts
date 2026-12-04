import { describe, expect, it } from 'vitest';
import { buildScoreXml, fitRange, forInstrument, scoreSynthEvents, writtenLine } from '../src/lib/score.ts';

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
  it('moves a line into the sax range (written B♭3–F♯6) by whole octaves, keeping its shape', () => {
    // Heard an octave low: written for alto sax it would start below the lowest B♭.
    const out = forInstrument([note(40), note(44), note(47)], undefined, 'saxAlto');
    expect(out.notes.map((n) => n.pitch)).toEqual([61, 65, 68]);
  });
  it('moves single notes still outside the range to the nearest playable octave', () => {
    expect(fitRange([note(60), note(62), note(100)], [58, 90]).map((n) => n.pitch)).toEqual([60, 62, 88]);
  });
});

describe('octave and voice for an instrument', () => {
  it('moves the line by octaves after the range fit', () => {
    expect(forInstrument([note(64)], undefined, 'saxAlto', 1).notes[0]!.pitch).toBe(64 + 9 + 12);
    expect(forInstrument([note(64)], undefined, undefined, -1).notes[0]!.pitch).toBe(52);
  });
  it('writes the voice for a sax and plays it back at the real pitch', () => {
    const score = { notes: [note(64)], bpm: 100 } as unknown as Parameters<typeof scoreSynthEvents>[1];
    expect(buildScoreXml('melody', { title: 'a', artist: '' }, undefined, score, { instrument: 'saxAlto' })).toContain('<step>C</step>');
    expect(scoreSynthEvents('melody', score, undefined, { instrument: 'saxAlto', octave: 1 })[0]!.pitch).toBe(76);
  });
});

describe('editing the voice written for an instrument', () => {
  it('opens the written notes, key and instrument in the editor', async () => {
    const { scoreToSheet } = await import('../src/lib/sheet/fromScore.ts');
    const score = { notes: [note(62)], bpm: 120 } as unknown as Parameters<typeof writtenLine>[2];
    const line = writtenLine('melody', { key: key('D', 'major'), chords: [] }, score, { instrument: 'trompete' });
    const sheet = scoreToSheet('melody', { id: 's', title: 'a', artist: '' }, line.analysis, { ...score, notes: line.notes }, { from: 1, to: 1 }, '', { instrument: 'trompete', clef: line.clef });
    expect(sheet.instrument).toBe('trompete');
    expect(sheet.keyFifths).toBe(4); // D major sounds, E major written
    expect(JSON.stringify(sheet.staves[0]!.measures[0]!.events)).toContain('"step":"E"');
  });
});
