import { isChordLine } from './chordSheet.ts';

/** What a reader wants to see of a chart: everything, without tablatures, or only the lyric. */
export type ChartDisplay = 'full' | 'noTabs' | 'lyrics';

export const CHART_DISPLAYS: { value: ChartDisplay; label: string }[] = [
  { value: 'full', label: 'Completa' },
  { value: 'noTabs', label: 'Sem tablatura' },
  { value: 'lyrics', label: 'Só letra' },
];

/** A tablature string line: "E|--3--|", "|-0-2-|", "e---5h7---". */
const isTabLine = (line: string): boolean => {
  const t = line.trim();
  return (t.match(/-/gu)?.length ?? 0) >= 3 && /^(?:[A-Ga-g][#b]?\s*)?[-|:\dhpbrtvsx~/\\().*^ ]+$/u.test(t) && (t.includes('|') || /^[A-Ga-g][#b]?-/u.test(t));
};
/** "[Tab - Intro]", "{c: Tablatura do solo}", "Tab:" — the heading of a tablature block. */
const isTabHeading = (line: string) => /^\s*[[{(]?\s*(?:c(?:omment)?\s*:\s*)?(?:tab|tablatura)\b/iu.test(line);
/** A line made of chord names only, with or without brackets, possibly after a label ("Intro: G D Em"). */
const isChordsOnly = (line: string) => {
  const plain = line.replace(/\[([^\]]*)\]/gu, ' $1 ').replace(/^\s*[\p{L} ]{1,20}:\s*/u, '').replace(/[|()]|\bx\d+\b/giu, ' ');
  return !!plain.trim() && isChordLine(plain);
};

/** The chart text with the parts the reader chose to hide left out; directives and section names stay. */
export const chartForDisplay = (chordPro: string, display: ChartDisplay): string => {
  if (display === 'full') return chordPro;
  let inTab = false;
  const kept: string[] = [];
  for (const line of chordPro.split(/\r?\n/u)) {
    const directive = /^\s*\{\s*([a-z_]+)/iu.exec(line)?.[1]?.toLowerCase();
    if (directive === 'start_of_tab' || directive === 'sot') { inTab = true; continue; }
    if (directive === 'end_of_tab' || directive === 'eot') { inTab = false; continue; }
    if (inTab || isTabLine(line) || isTabHeading(line)) continue;
    if (display === 'lyrics' && !directive) {
      if (isChordsOnly(line)) continue;
      const lyric = line.replace(/\[[^\]]*\]/gu, '').replace(/ {2,}/gu, ' ');
      if (!lyric.trim()) continue;
      kept.push(lyric);
      continue;
    }
    kept.push(line);
  }
  return kept.join('\n');
};
