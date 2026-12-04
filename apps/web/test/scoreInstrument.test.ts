import { describe, expect, it } from 'vitest';
import { buildScoreXml, cleanLine, fitHarmony, fitRange, forInstrument, scoreSynthEvents, writtenLine } from '../src/lib/score.ts';

const key = (root: string, mode: 'major' | 'minor') => ({ root, mode, label: `${root} ${mode}`, index: 0, margin: 0 });
const note = (pitch: number) => ({ pitch, start: 0, end: 1, velocity: 1 });

describe('Outros written for an instrument', () => {
  it('writes a B♭ trumpet a tone up: D major becomes E major, chords stay as heard', () => {
    const out = forInstrument([note(62)], { key: key('D', 'major'), chords: [{ start: 0, end: 1, raw: 'D:maj', label: 'D' }, { start: 1, end: 2, raw: 'N', label: 'N' }] }, 'trompete');
    expect(out.notes[0]!.pitch).toBe(64);
    expect(out.analysis!.key.root).toBe('E');
    expect(out.analysis!.chords.map((c) => c.raw)).toEqual(['D:maj', 'N']);
    expect(out.clef).toBe('treble');
  });
  it('writes an E♭ alto sax a major sixth up, minor keys included', () => {
    const out = forInstrument([note(59)], { key: key('B', 'minor'), chords: [{ start: 0, end: 1, raw: 'B:min7', label: 'Bm7' }] }, 'saxAlto');
    expect(out.notes[0]!.pitch).toBe(68);
    expect(out.analysis!.key.root).toBe('G#');
    expect(out.analysis!.chords[0]!.raw).toBe('B:min7');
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

describe('fitting the line to the harmony', () => {
  const analysis = { key: key('C', 'major'), chords: [{ start: 0, end: 2, raw: 'A:min', label: 'Am' }, { start: 2, end: 4, raw: 'E:7', label: 'E7' }] };
  const at = (pitch: number, start: number) => ({ pitch, start, end: start + 0.5, velocity: 1 });
  it('moves a note outside key and chord a semitone, preferring a chord tone; keeps chord tones', () => {
    const out = fitHarmony([at(61, 0), at(68, 2), at(70, 0)], analysis);
    expect(out.map((n) => n.pitch)).toEqual([60, 68, 69]); // C# → C, G# fits E7, Bb → A (chord tone of Am)
  });
  it('cleans split notes, lone octave slips and quiet blips', () => {
    const notes = [at(60, 0), { ...at(60, 0.55), end: 1 }, at(74, 1.1), at(62, 1.7), { pitch: 65, start: 2.3, end: 2.33, velocity: 0.1 }, at(64, 2.5)];
    expect(cleanLine(notes).map((n) => [n.pitch, n.start])).toEqual([[60, 0], [62, 1.1], [62, 1.7], [64, 2.5]]);
  });
  it('writes the key and repeats the chord on every bar', () => {
    const score = { notes: [], other: { notes: [at(60, 0), at(62, 7)] }, bpm: 120 } as unknown as Parameters<typeof writtenLine>[2];
    const xml = buildScoreXml('other', { title: 'a', artist: '' }, { key: key('D', 'major'), chords: [{ start: 0, end: 8, raw: 'D:maj', label: 'D' }] }, score, { instrument: 'trompete' })!;
    expect(xml).toContain('<words>Tom: D · na pauta: E</words>');
    expect(xml.match(/<harmony/g)!.length).toBeGreaterThanOrEqual(4);
  });
});
