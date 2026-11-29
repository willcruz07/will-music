import { X } from 'lucide-react';
import { useState } from 'react';
import { CHORD_TYPES, ROOTS, SOLFEGE } from '../../lib/chordTheory.ts';
import { chordPitches } from '../../lib/sheet/chords.ts';
import { NOTE_NAMES } from '../../lib/sheet/model.ts';
import { BottomSheet } from '../../ui/BottomSheet.tsx';
import { Button } from '../../ui/Button.tsx';

export type PickedChord = { root: string; suffix: string };
const label = (c: PickedChord) => `${c.root}${c.suffix}`;
const accidental = (n: string) => n.replace('#', '♯').replace(/b$/u, '♭');
const solfege = (root: string) => `${SOLFEGE[root[0]!]}${root.length > 1 ? (root[1] === 'b' ? '♭' : '♯') : ''}`;

/**
 * The chord drawer of the score editor: pick a root, see every kind of chord with its notes, choose several in order
 * and write them one after another at the cursor, each with its name above. The old chord mode (a typed letter adds
 * a note to the selected one) stays as a switch here.
 */
export const ChordDrawer = ({ figureLabel, chordMode, onChordMode, onInsert, onClose }: {
  figureLabel: string; chordMode: boolean; onChordMode: (on: boolean) => void; onInsert: (chords: PickedChord[]) => void; onClose: () => void;
}) => {
  const [root, setRoot] = useState('C');
  const [picked, setPicked] = useState<PickedChord[]>([]);
  return (
    <BottomSheet title="Acordes" onClose={onClose} size="wide">
      {() => (
        <div className="pb-4">
          <p className="text-sm text-muted-foreground">Escolha a tônica e toque nos acordes, na ordem em que vão entrar. Cada um é escrito no cursor como {figureLabel}, com o nome acima.</p>
          <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Tônica">
            {ROOTS.map((r) => (
              <button key={r} type="button" aria-pressed={root === r} onClick={() => setRoot(r)} className={`min-h-10 min-w-11 rounded-xl border px-2 text-sm font-semibold ${root === r ? 'border-primary bg-primary/15 text-chord' : 'border-border bg-surface hover:bg-muted'}`}>
                {accidental(r)}<span className="block text-[10px] font-normal text-muted-foreground">{solfege(r)}</span>
              </button>
            ))}
          </div>
          <ul className="mt-3 grid max-h-[40dvh] gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2">
            {CHORD_TYPES.map((t) => {
              const chord = { root, suffix: t.suffix };
              const notes = chordPitches(root, t.suffix).map((p) => `${NOTE_NAMES[p.step]}${p.alter > 0 ? '♯' : p.alter < 0 ? '♭' : ''}`);
              const count = picked.filter((c) => label(c) === label(chord)).length;
              return (
                <li key={t.suffix}>
                  <button type="button" onClick={() => setPicked((list) => [...list, chord])} className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-border bg-surface px-3 py-2 text-left hover:bg-muted">
                    <span className="min-w-16 font-bold text-chord">{accidental(label(chord))}</span>
                    <span className="min-w-0 flex-1"><span className="block text-sm">{t.name}</span><span className="block truncate text-xs text-muted-foreground">{notes.join(' · ')}</span></span>
                    {count > 0 && <span className="rounded-full bg-primary px-2 text-xs font-semibold text-primary-foreground">{count}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="mt-3 rounded-xl bg-muted p-3">
            <p className="text-sm font-semibold">Selecionados ({picked.length})</p>
            {picked.length ? (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {picked.map((c, i) => (
                  <span key={i} className="inline-flex items-center gap-1 rounded-lg bg-surface py-1 pl-2 pr-1 text-sm font-semibold text-chord">
                    {i + 1}. {accidental(label(c))}
                    <button type="button" aria-label={`Tirar ${label(c)}`} onClick={() => setPicked((list) => list.filter((_, j) => j !== i))} className="inline-flex size-6 items-center justify-center rounded hover:bg-muted"><X className="size-3.5" /></button>
                  </span>
                ))}
              </div>
            ) : <p className="mt-1 text-xs text-muted-foreground">Nenhum acorde ainda.</p>}
          </div>
          <label className="mt-3 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={chordMode} onChange={(e) => onChordMode(e.target.checked)} className="size-4 accent-primary" />
            Modo acorde: cada letra digitada soma uma nota à nota selecionada (Shift+letra faz o mesmo)
          </label>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button disabled={!picked.length} onClick={() => onInsert(picked)}>Inserir {picked.length || ''} {picked.length === 1 ? 'acorde' : 'acordes'}</Button>
            <Button variant="outline" disabled={!picked.length} onClick={() => setPicked([])}>Limpar</Button>
            <Button variant="ghost" onClick={onClose}>Fechar</Button>
          </div>
        </div>
      )}
    </BottomSheet>
  );
};
