import { expect, test } from 'vitest';
import { recordingToSheet } from './fromScore.ts';
import { eventTicks, measureTicks } from './model.ts';

const base = { title: 'Gravação', author: 'Prof', sound: 'melody' as const, keyFifths: 0, tempo: 60 };
const note = (pitch: number, start: number, end: number) => ({ pitch, start, end, velocity: 0.7 });

test('a slightly early or late take snaps to the beat and fills whole 4/4 bars', () => {
  // At 60 BPM a beat is one second: C D E F, played a little off, then G held over the bar line.
  const sheet = recordingToSheet({ ...base, staffType: 'single' }, [note(60, -0.04, 0.95), note(62, 1.03, 1.9), note(64, 2.02, 3), note(65, 2.97, 4.02), note(67, 4.01, 9.5)], 'sixteenth');
  const full = measureTicks(sheet);
  expect(sheet.timeSignature).toEqual({ beats: 4, unit: 4 });
  for (const m of sheet.staves[0]!.measures) expect(m.events.reduce((n, e) => n + eventTicks(e, sheet), 0)).toBe(full);
  const first = sheet.staves[0]!.measures[0]!.events;
  expect(first.map((e) => e.kind === 'note' ? (e.pitches ?? []).map((p) => 'step' in p ? p.step : '') : 'rest')).toEqual([['C'], ['D'], ['E'], ['F']]);
  expect(first.every((e) => e.duration === 'quarter')).toBe(true);
  expect(sheet.staves[0]!.measures[1]!.events.at(-1)).toMatchObject({ kind: 'note', tieToNext: true });
});

test('piano splits the hands at middle C and the eighth grid is coarser', () => {
  const sheet = recordingToSheet({ ...base, staffType: 'piano' }, [note(48, 0, 1), note(64, 0.1, 0.4), note(67, 0.4, 1)], 'eighth');
  const pitches = (staff: number) => sheet.staves[staff]!.measures[0]!.events.flatMap((e) => e.kind === 'note' ? (e.pitches ?? []).map((p) => 'step' in p ? `${p.step}${p.octave}` : '') : []);
  expect(pitches(0)).toEqual(['E4', 'G4']);
  expect(pitches(1)).toEqual(['C3']);
  expect(sheet.staves[0]!.measures[0]!.events[0]).toMatchObject({ duration: 'eighth' });
});

test('a bass note held under the melody keeps its full length', () => {
  const sheet = recordingToSheet({ ...base, staffType: 'piano' }, [note(48, 0, 4), note(64, 0, 1), note(65, 1, 2), note(67, 2, 3), note(69, 3, 4)], 'sixteenth');
  expect(sheet.staves[1]!.measures[0]!.events).toMatchObject([{ kind: 'note', duration: 'whole' }]);
  expect(sheet.staves[0]!.measures[0]!.events.some((e) => e.articulations?.length)).toBe(false);
});

test('an empty take is an error, not a blank sheet', () => {
  expect(() => recordingToSheet({ ...base, staffType: 'single' }, [], 'sixteenth')).toThrow('Nenhuma nota');
});

test('a take written from a measure replaces the measures it fills and grows the sheet', async () => {
  const { createSheet } = await import('./model.ts');
  const { replaceMeasures } = await import('./edit.ts');
  const sheet = createSheet({ ...base, staffType: 'single', timeSignature: { beats: 4, unit: 4 }, measures: 2 });
  const take = recordingToSheet({ ...base, staffType: 'single' }, [note(60, 0, 4), note(62, 4, 8)], 'sixteenth');
  const next = replaceMeasures(sheet, 1, take);
  expect(next.staves[0]!.measures).toHaveLength(3);
  expect(next.staves[0]!.measures[0]!.events[0]!.kind).toBe('measureRest');
  expect(next.staves[0]!.measures[2]!.events[0]).toMatchObject({ kind: 'note', duration: 'whole' });
});
