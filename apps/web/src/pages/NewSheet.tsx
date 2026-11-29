import { ArrowLeft } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useAccount } from '../lib/account.ts';
import { type Clef, createSheet, type SheetSound, type StaffType } from '../lib/sheet/model.ts';
import { INSTRUMENT_IDS, INSTRUMENTS, type InstrumentId, writtenFifths } from '../lib/sheet/instruments.ts';

const MAJOR = ['Dó♭', 'Sol♭', 'Ré♭', 'Lá♭', 'Mi♭', 'Si♭', 'Fá', 'Dó', 'Sol', 'Ré', 'Lá', 'Mi', 'Si', 'Fá♯', 'Dó♯'];
const keyName = (fifths: number) => `${MAJOR[fifths + 7]} maior${fifths ? ` (${Math.abs(fifths)}${fifths > 0 ? '♯' : '♭'})` : ''}`;
import { Button } from '../ui/Button.tsx';
import { SheetSelect } from '../ui/SheetSelect.tsx';

const KEYS: { fifths: number; label: string }[] = [
  { fifths: 0, label: 'Dó maior / Lá menor' }, { fifths: 1, label: 'Sol maior / Mi menor (1♯)' }, { fifths: 2, label: 'Ré maior / Si menor (2♯)' },
  { fifths: 3, label: 'Lá maior / Fá♯ menor (3♯)' }, { fifths: 4, label: 'Mi maior / Dó♯ menor (4♯)' }, { fifths: -1, label: 'Fá maior / Ré menor (1♭)' },
  { fifths: -2, label: 'Si♭ maior / Sol menor (2♭)' }, { fifths: -3, label: 'Mi♭ maior / Dó menor (3♭)' }, { fifths: -4, label: 'Lá♭ maior / Fá menor (4♭)' },
];
const METERS: { beats: number; unit: 2 | 4 | 8; label: string }[] = [
  { beats: 4, unit: 4, label: '4/4' }, { beats: 3, unit: 4, label: '3/4' }, { beats: 2, unit: 4, label: '2/4' }, { beats: 6, unit: 8, label: '6/8' }, { beats: 2, unit: 2, label: '2/2' },
];
const TYPES: { type: StaffType; label: string; hint: string }[] = [
  { type: 'single', label: 'Uma pauta', hint: 'Melodia, voz, violão, flauta, baixo.' },
  { type: 'piano', label: 'Piano', hint: 'Duas pautas: mão direita (sol) e esquerda (fá).' },
  { type: 'drums', label: 'Bateria', hint: 'Bumbo, caixa, chimbal, tons e pratos.' },
];
const option = (active: boolean) => `rounded-xl border p-3 text-left transition-colors ${active ? 'border-primary bg-primary/10' : 'border-border bg-surface hover:bg-muted'}`;

/** New score: type, sound, key, meter, tempo and size; the score starts with complete measures of rests. */
export const NewSheet = () => {
  const navigate = useNavigate();
  const { user } = useAccount();
  const [type, setType] = useState<StaffType>('single');
  const [sound, setSound] = useState<SheetSound>('melody');
  const [clef, setClef] = useState<Clef>('treble');
  const [keyFifths, setKey] = useState(0);
  const [meter, setMeter] = useState(METERS[0]!);
  const [tempo, setTempo] = useState(80);
  const [measures, setMeasures] = useState(8);
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState(user?.name ?? '');
  const [busy, setBusy] = useState(false);
  const [instrument, setInstrument] = useState<InstrumentId>('voz');
  const [midi, setMidi] = useState(false);
  const [step, setStep] = useState<'sixteenth' | 'eighth'>('sixteenth');
  const recordMidi = midi && type !== 'drums';

  const single = type === 'single';
  const written = single ? writtenFifths(keyFifths, instrument) : keyFifths;
  const transposing = single && INSTRUMENTS[instrument].transpose % 12 !== 0;
  // MIDI: a short blank 4/4 score opens in the editor with the recorder ready; the take writes over it while playing.
  const create = () => {
    setBusy(true);
    const sheet = createSheet({ title: title || (recordMidi ? 'Gravação MIDI' : ''), author, staffType: type, sound, clef, keyFifths: written, instrument: single ? instrument : undefined, timeSignature: recordMidi ? { beats: 4, unit: 4 } : { beats: meter.beats, unit: meter.unit }, tempo, measures: recordMidi ? 4 : measures });
    navigate(`/partitura/${sheet.id}`, { replace: true, state: { draft: sheet, ...(recordMidi ? { record: true, midiStep: step } : {}) } });
  };

  return (
    <section className="mx-auto max-w-2xl pb-8">
      <Link to="/?aba=partituras" className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-chord"><ArrowLeft className="size-4" /> Partituras</Link>
      <h1 className="mt-2 font-[family-name:var(--font-display)] text-3xl font-semibold">Nova partitura</h1>

      <h2 className="mt-6 text-sm font-semibold">Tipo</h2>
      <div className="mt-2 grid gap-2 sm:grid-cols-3">
        {TYPES.map((t) => <button key={t.type} type="button" aria-pressed={type === t.type} className={option(type === t.type)} onClick={() => setType(t.type)}><span className="font-semibold">{t.label}</span><span className="mt-1 block text-xs text-muted-foreground">{t.hint}</span></button>)}
      </div>

      {type === 'single' && <>
        <h2 className="mt-5 text-sm font-semibold">Instrumento</h2>
        <p className="mt-1 text-xs text-muted-foreground">A pauta já sai na clave e na tonalidade do instrumento, e a reprodução usa o som dele.</p>
        {[...new Set(INSTRUMENT_IDS.map((id) => INSTRUMENTS[id].group))].map((group) => (
          <div key={group} className="mt-2">
            <p className="text-xs font-semibold text-muted-foreground">{group}</p>
            <div className="mt-1 flex flex-wrap gap-2">
              {INSTRUMENT_IDS.filter((id) => INSTRUMENTS[id].group === group).map((id) => <button key={id} type="button" aria-pressed={instrument === id} className={`${option(instrument === id)} py-2`} onClick={() => { setInstrument(id); setSound(INSTRUMENTS[id].sound); setClef(INSTRUMENTS[id].clef); }}>{INSTRUMENTS[id].name}</button>)}
            </div>
          </div>
        ))}
        <div className="mt-2 flex flex-wrap gap-2">
          {(['treble', 'bass'] as Clef[]).map((c) => <button key={c} type="button" aria-pressed={clef === c} className={option(clef === c)} onClick={() => setClef(c)}>{c === 'treble' ? 'Clave de sol' : 'Clave de fá'}</button>)}
        </div>
        {(sound === 'guitar' || sound === 'bass') && <p className="mt-2 text-xs text-muted-foreground">Violão e baixo são escritos uma oitava acima do som; a clave aparece com um 8 embaixo e a reprodução segue essa leitura.</p>}
      </>}

      {type !== 'drums' && <>
        <h2 className="mt-5 text-sm font-semibold">Como começar</h2>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <button type="button" aria-pressed={!midi} className={option(!midi)} onClick={() => setMidi(false)}><span className="font-semibold">Em branco</span><span className="mt-1 block text-xs text-muted-foreground">Compassos vazios para escrever nota por nota.</span></button>
          <button type="button" aria-pressed={midi} className={option(midi)} onClick={() => setMidi(true)}><span className="font-semibold">Gravar pelo teclado MIDI</span><span className="mt-1 block text-xs text-muted-foreground">Toque com o metrônomo e a partitura é escrita a partir da gravação.</span></button>
        </div>
      </>}

      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        {type !== 'drums' && <div className="text-sm font-semibold">{single ? 'Tom da música (som real)' : 'Tom'}
          <SheetSelect label={single ? 'Tom da música' : 'Tom'} title="Escolha o tom" value={String(keyFifths)} onChange={(v) => setKey(Number(v))} className="mt-1 min-h-11 w-full rounded-xl font-normal"
            options={KEYS.map((k) => ({ value: String(k.fifths), label: k.label, hint: transposing ? `Na pauta: ${keyName(writtenFifths(k.fifths, instrument))}` : undefined }))} />
          {transposing && <span className="mt-1 block text-xs font-normal text-muted-foreground">Na pauta do {INSTRUMENTS[instrument].name}: {keyName(written)}. O som sai em {keyName(keyFifths)}.</span>}
        </div>}
        {recordMidi ? <div className="text-sm font-semibold">Menor figura
          <div className="mt-1 flex flex-wrap gap-1.5">{([['sixteenth', 'Semicolcheia'], ['eighth', 'Colcheia']] as const).map(([value, label]) => <button key={value} type="button" aria-pressed={step === value} className={`${option(step === value)} py-2`} onClick={() => setStep(value)}>{label}</button>)}</div>
          <p className="mt-1 text-xs font-normal text-muted-foreground">As notas se encaixam nessa grade. A gravação é escrita em 4/4.</p>
        </div> : <div className="text-sm font-semibold">Compasso
          <div className="mt-1 flex flex-wrap gap-1.5">{METERS.map((m) => <button key={m.label} type="button" aria-pressed={meter === m} className={`${option(meter === m)} min-w-14 py-2 text-center`} onClick={() => setMeter(m)}>{m.label}</button>)}</div>
        </div>}
        <label className="text-sm font-semibold">Andamento: {tempo} BPM
          <input type="range" min={40} max={200} step={2} value={tempo} onChange={(e) => setTempo(Number(e.target.value))} className="mt-2 block w-full accent-primary" />
        </label>
        {!recordMidi && <label className="text-sm font-semibold">Compassos
          <input type="number" min={1} max={200} value={measures} onChange={(e) => setMeasures(Math.max(1, Math.min(200, Number(e.target.value) || 1)))} className="mt-1 block min-h-11 w-full rounded-xl border border-border bg-background px-3 font-normal" />
        </label>}
        <label className="text-sm font-semibold">Título
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex.: Exercício de leitura 1" className="mt-1 block min-h-11 w-full rounded-xl border border-border bg-background px-3 font-normal" />
        </label>
        <label className="text-sm font-semibold">Professor(a)
          <input value={author} onChange={(e) => setAuthor(e.target.value)} className="mt-1 block min-h-11 w-full rounded-xl border border-border bg-background px-3 font-normal" />
        </label>
      </div>

      <Button className="mt-6" disabled={busy} onClick={create}>{busy ? 'Criando…' : recordMidi ? 'Criar e gravar' : 'Criar e começar a escrever'}</Button>
    </section>
  );
};
