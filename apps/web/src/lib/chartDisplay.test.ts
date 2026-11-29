import { expect, test } from 'vitest';
import { chartForDisplay } from './chartDisplay.ts';

const chart = [
  '{title: Teste}',
  '{c: Intro}',
  '[G] [D] [Em] [C]',
  '[Tab - Intro]',
  'E|-----3---2---|',
  'B|---3---3-----|',
  'e---5h7---',
  '{sot}',
  'qualquer coisa dentro do bloco',
  '{eot}',
  '{c: Refrão}',
  '[G]Eu canto [D]agora [x2]',
  'Intro: G D Em C',
].join('\n');

test('noTabs drops tablatures and keeps chords and lyric', () => {
  expect(chartForDisplay(chart, 'noTabs').split('\n')).toEqual(['{title: Teste}', '{c: Intro}', '[G] [D] [Em] [C]', '{c: Refrão}', '[G]Eu canto [D]agora [x2]', 'Intro: G D Em C']);
});

test('lyrics keeps only the words and the section names', () => {
  expect(chartForDisplay(chart, 'lyrics').split('\n')).toEqual(['{title: Teste}', '{c: Intro}', '{c: Refrão}', 'Eu canto agora ']);
});

test('full is untouched and plain lyrics with dashes stay', () => {
  expect(chartForDisplay(chart, 'full')).toBe(chart);
  expect(chartForDisplay('Vem - vem - vem comigo', 'noTabs')).toBe('Vem - vem - vem comigo');
});
