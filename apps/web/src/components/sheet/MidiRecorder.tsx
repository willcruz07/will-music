import type { NoteEvent } from '@will-music/engine';
import { Circle, Piano, RefreshCw, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { type MidiAccessState, type Recording, requestMidi, startRecording } from '../../lib/midiRecorder.ts';
import { Button } from '../../ui/Button.tsx';
import { SheetSelect } from '../../ui/SheetSelect.tsx';

const BEATS = 4;
type Status = MidiAccessState['status'] | 'idle';

/**
 * MIDI recording controls: detect the keyboards connected to the computer, pick the input, then record over the
 * metronome (one bar of count-in) until Stop. `onProgress` gets the notes so far on every beat after the count-in, so
 * the score can be written while playing; `onDone` gets all the notes and the tempo they were played at.
 */
export const MidiRecorder = ({ bpm, busy, autoDetect, onStart, onProgress, onDone }: {
  bpm: number; busy?: boolean; autoDetect?: boolean; onStart?: () => void; onProgress?: (notes: NoteEvent[], bpm: number) => void; onDone: (notes: NoteEvent[], bpm: number) => void;
}) => {
  const [status, setStatus] = useState<Status>('idle');
  const [access, setAccess] = useState<MIDIAccess | null>(null);
  const [inputs, setInputs] = useState<MIDIInput[]>([]);
  const [inputId, setInputId] = useState('');
  const [monitor, setMonitor] = useState(true);
  const [beat, setBeat] = useState<number | null>(null);
  const recording = useRef<{ take: Recording; bpm: number } | null>(null);

  useEffect(() => () => { recording.current?.take.stop(); }, []);
  useEffect(() => {
    if (!access) return;
    const update = () => {
      const list = [...access.inputs.values()].filter((i) => i.state !== 'disconnected');
      setInputs(list);
      setInputId((id) => (list.some((i) => i.id === id) ? id : list[0]?.id ?? ''));
    };
    update();
    access.onstatechange = update;
    return () => { access.onstatechange = null; };
  }, [access]);

  const detect = () => {
    setStatus('asking');
    void requestMidi().then((state) => { setStatus(state.status); setAccess(state.access ?? null); });
  };
  useEffect(() => { if (autoDetect) detect(); }, []);
  const input = inputs.find((i) => i.id === inputId);
  const start = () => {
    if (!input) return;
    setBeat(-1);
    onStart?.();
    const onBeat = (i: number) => {
      setBeat(i);
      const current = recording.current;
      if (current && i >= BEATS) onProgress?.(current.take.peek(), current.bpm);
    };
    recording.current = { take: startRecording({ input, bpm, beatsPerBar: BEATS, monitor, onBeat }), bpm };
  };
  const stop = () => {
    const current = recording.current;
    recording.current = null;
    setBeat(null);
    if (current) onDone(current.take.stop(), current.bpm);
  };

  if (status === 'idle' || status === 'asking') {
    return (
      <div className="mt-4 rounded-2xl border border-border bg-surface p-4">
        <p className="text-sm text-muted-foreground">Ligue o teclado MIDI no computador e detecte as entradas. O navegador pede permissão na primeira vez.</p>
        <Button className="mt-3" disabled={status === 'asking'} onClick={detect}><Piano className="size-4" /> {status === 'asking' ? 'Detectando…' : 'Detectar teclado MIDI'}</Button>
      </div>
    );
  }
  if (status !== 'ready') {
    return (
      <div role="alert" className="mt-4 rounded-2xl border border-border bg-surface p-4 text-sm">
        <p>{status === 'unsupported' ? 'Este navegador não lê teclados MIDI. Use o Chrome ou o Edge no computador.' : 'O acesso ao MIDI foi negado. Libere o MIDI nas permissões do site e tente de novo.'}</p>
        {status === 'denied' && <Button className="mt-3" variant="outline" onClick={detect}><RefreshCw className="size-4" /> Tentar de novo</Button>}
      </div>
    );
  }

  const recordingNow = beat !== null;
  const counting = recordingNow && beat < BEATS;
  return (
    <div className="mt-4 rounded-2xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1 text-sm font-semibold">Teclado de entrada
          <SheetSelect label="Teclado de entrada" title="Escolha o teclado MIDI" value={inputId} disabled={recordingNow || !inputs.length} onChange={setInputId} className="mt-1 min-h-11 w-full rounded-xl font-normal"
            options={inputs.length ? inputs.map((i) => ({ value: i.id, label: i.name || 'Dispositivo MIDI', hint: i.manufacturer || undefined })) : [{ value: '', label: 'Nenhum teclado conectado' }]} />
        </div>
        <Button variant="outline" disabled={recordingNow} onClick={detect}><RefreshCw className="size-4" /> Detectar de novo</Button>
      </div>
      {!inputs.length && <p role="status" className="mt-2 text-xs text-muted-foreground">Ligue o teclado; ele aparece na lista sozinho, ou toque em Detectar de novo.</p>}
      <label className="mt-3 flex items-center gap-2 text-sm">
        <input type="checkbox" checked={monitor} disabled={recordingNow} onChange={(e) => setMonitor(e.target.checked)} className="size-4 accent-primary" />
        Ouvir as notas pelo app (desligue se o teclado já tem som próprio)
      </label>

      {/* Transport: record / stop, with the count-in and the bar being recorded. */}
      <div className="mt-4 flex flex-wrap items-center gap-4 rounded-xl bg-background p-3">
        {recordingNow
          ? <button type="button" onClick={stop} aria-label="Parar e escrever a partitura" className="inline-flex size-14 shrink-0 items-center justify-center rounded-full bg-foreground text-background"><Square className="size-5 fill-current" /></button>
          : <button type="button" onClick={start} disabled={!input || busy} aria-label="Gravar" className="inline-flex size-14 shrink-0 items-center justify-center rounded-full bg-danger text-white disabled:opacity-40"><Circle className="size-6 fill-current" /></button>}
        <div className="min-w-0">
          <p role="status" aria-live="polite" className="font-semibold tabular-nums">
            {!recordingNow ? 'Pronto para gravar' : counting ? `Prepare-se… ${beat < 0 ? BEATS : BEATS - beat}` : `Gravando · compasso ${Math.floor(beat / BEATS)}`}
          </p>
          <p className="text-xs text-muted-foreground">{recordingNow ? 'Toque o quadrado para parar e escrever a partitura.' : `Metrônomo a ${bpm} BPM, com um compasso de contagem.`}</p>
        </div>
        <div className="ml-auto flex gap-1.5" aria-hidden>
          {Array.from({ length: BEATS }, (_, i) => {
            const on = recordingNow && beat >= 0 && beat % BEATS === i;
            return <span key={i} className={`size-3 rounded-full transition-colors ${on ? (counting ? 'bg-chord' : 'bg-danger') : 'bg-border'}`} />;
          })}
        </div>
      </div>
    </div>
  );
};
