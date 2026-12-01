import { Minus, Plus } from 'lucide-react';

const WHITE = [0, 2, 4, 5, 7, 9, 11];
const NAMES = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
// Left edge of each black key, in white-key widths from the octave's C.
const BLACK: [number, number][] = [[1, 0.65], [3, 1.65], [6, 3.65], [8, 4.65], [10, 5.65]];

/** Octaves that fit the screen: 1–2 on a phone, up to 7 on a wide computer screen. */
export const fittingOctaves = (width: number) => Math.max(1, Math.min(7, Math.floor(width / 190)));

/**
 * A drawn piano keyboard for writing notes: `octaves` octaves from C of `startOctave`, each key gives its MIDI note.
 * `lit` keys glow (the notes being played, or the selected note).
 */
export const PianoKeyboard = ({ octaves, startOctave, lit, onKey, onOctaves, onShift }: {
  octaves: number; startOctave: number; lit: ReadonlySet<number>;
  onKey: (midi: number) => void; onOctaves: (n: number) => void; onShift: (delta: number) => void;
}) => {
  const first = (startOctave + 1) * 12;
  const whites = octaves * 7 + 1; // ends on a C, like a real keyboard
  const key = (midi: number, black: boolean) => `${lit.has(midi) ? (black ? 'bg-primary' : 'bg-primary/70') : black ? 'bg-neutral-900 hover:bg-neutral-700' : 'bg-white hover:bg-neutral-100'}`;
  return (
    <div className="mt-2 rounded-2xl border border-border bg-surface p-2">
      <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
        <span className="inline-flex items-center rounded-xl border border-border" role="group" aria-label="Oitava do teclado">
          <button type="button" aria-label="Oitava abaixo" disabled={startOctave <= 1} onClick={() => onShift(-1)} className="inline-flex size-10 items-center justify-center disabled:opacity-40"><Minus className="size-4" /></button>
          <span className="px-1 text-xs font-semibold tabular-nums">C{startOctave}–C{startOctave + octaves}</span>
          <button type="button" aria-label="Oitava acima" disabled={startOctave + octaves >= 8} onClick={() => onShift(1)} className="inline-flex size-10 items-center justify-center disabled:opacity-40"><Plus className="size-4" /></button>
        </span>
        <span className="inline-flex items-center gap-1" role="group" aria-label="Quantidade de oitavas">
          <span className="text-xs text-muted-foreground">Oitavas</span>
          {[1, 2, 3, 4, 5, 6, 7].map((n) => (
            <button key={n} type="button" aria-pressed={octaves === n} onClick={() => onOctaves(n)} className={`size-8 rounded-lg border text-xs font-semibold ${octaves === n ? 'border-primary bg-primary/15 text-chord' : 'border-border hover:bg-muted'}`}>{n}</button>
          ))}
        </span>
      </div>
      <div className="overflow-x-auto pb-1">
        <div className="relative h-32 select-none" style={{ minWidth: whites * 26 }} role="group" aria-label="Teclado">
          <div className="absolute inset-0 flex">
            {Array.from({ length: whites }, (_, i) => {
              const midi = first + Math.floor(i / 7) * 12 + WHITE[i % 7]!;
              const name = `${NAMES[i % 7]}${startOctave + Math.floor(i / 7)}`;
              return (
                <button key={midi} type="button" aria-label={name} onClick={() => onKey(midi)} className={`relative flex-1 rounded-b-md border border-neutral-400 ${key(midi, false)}`}>
                  {i % 7 === 0 && <span className="pointer-events-none absolute inset-x-0 bottom-1 text-center text-[10px] font-semibold text-neutral-500">{name}</span>}
                </button>
              );
            })}
          </div>
          {Array.from({ length: octaves }, (_, o) => BLACK.map(([semi, left]) => {
            const midi = first + o * 12 + semi;
            return (
              <button key={midi} type="button" aria-label={`${NAMES[WHITE.indexOf(semi - 1)]}#${startOctave + o}`} onClick={() => onKey(midi)}
                className={`absolute top-0 h-[60%] rounded-b-md border border-neutral-900 ${key(midi, true)}`}
                style={{ left: `${((o * 7 + left) / whites) * 100}%`, width: `${(0.7 / whites) * 100}%` }} />
            );
          }))}
        </div>
      </div>
    </div>
  );
};
