import { expect, test } from 'vitest';
import { chordPitches } from './chords.ts';
import { writtenFifths, writtenOffset } from './instruments.ts';
import { createSheet } from './model.ts';
import { sheetToMusicXml } from './musicxml.ts';

test('a song in D major is written in E for B♭ trumpet, B for alto sax, E for tenor sax', () => {
  expect(writtenFifths(2, 'trompete')).toBe(4);
  expect(writtenFifths(2, 'saxAlto')).toBe(5);
  expect(writtenFifths(2, 'saxTenor')).toBe(4);
  expect(writtenFifths(2, 'trompa')).toBe(3);
  expect(writtenFifths(2, 'flauta')).toBe(2);
  expect(writtenFifths(2, 'violao')).toBe(2);
  expect(writtenFifths(5, 'saxAlto')).toBe(-4); // B → G♯ (8♯) is written as A♭
  expect(writtenOffset('trompete')).toBe(2);
});

test('the MusicXML carries the instrument sound and its transposition', () => {
  const base = { title: 'T', author: '', staffType: 'single' as const, sound: 'melody' as const, keyFifths: 4, timeSignature: { beats: 4, unit: 4 as const }, tempo: 80, measures: 1 };
  const tenor = sheetToMusicXml(createSheet({ ...base, instrument: 'saxTenor' }));
  expect(tenor).toContain('<midi-program>67</midi-program>');
  expect(tenor).toContain('<transpose><diatonic>-1</diatonic><chromatic>-2</chromatic><octave-change>-1</octave-change></transpose>');
  expect(sheetToMusicXml(createSheet({ ...base, instrument: 'flauta' }))).not.toContain('<transpose>');
  expect(sheetToMusicXml(createSheet({ ...base, sound: 'guitar' }))).toContain('<octave-change>-1</octave-change>');
});

test('chords are stacked from the root with their own spelling', () => {
  expect(chordPitches('G', '7')).toEqual([{ step: 'G', alter: 0, octave: 4 }, { step: 'B', alter: 0, octave: 4 }, { step: 'D', alter: 0, octave: 5 }, { step: 'F', alter: 0, octave: 5 }]);
  expect(chordPitches('Bb', 'm', true).map((p) => `${p.step}${p.alter}${p.octave}`)).toEqual(['B-13', 'D-14', 'F04']);
  expect(chordPitches('C', '°7').map((p) => `${p.step}${p.alter}${p.octave}`)).toEqual(['C04', 'E-14', 'G-14', 'A04']);
});
