import { Download, Minus, Plus, RotateCcw, Save } from 'lucide-react';
import { ProcessCard } from './ProcessCard.tsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { Analysis, Chart, Song, StemsRecord } from '../lib/db.ts';
import { generateStudioScore, saveStudioScores, SCORE_TRACKS, studioScoreReady, type StudioScore } from '../lib/studioScore.ts';
import { buildScoreXml, downloadText, isLinePart, type LineLook, scoreGrid, scoreSynthEvents, SCORE_TYPES, type ScoreProgress, type ScoreType } from '../lib/score.ts';
import { skipTicksOf } from '@will-music/engine';
import type { PlayerControls } from './Player.tsx';
import { ScorePlayer, type ScorePlayerHandle } from './ScorePlayer.tsx';
import { rovingKeys } from '../lib/a11y.ts';
import { Button } from '../ui/Button.tsx';
import { ScrollStrip } from './ScrollStrip.tsx';
import { SheetSelect } from '../ui/SheetSelect.tsx';
import { INSTRUMENTS, type InstrumentId } from '../lib/sheet/instruments.ts';
import { ProgressBar } from './AnalysisProgress.tsx';
import { type ScoreCursor, ScoreView } from './ScoreView.tsx';
import { chartLineStarts, lyricTexts } from '../lib/lineTimes.ts';
import { ScoreSkeleton } from './StudioSkeletons.tsx';
import { PrintScoreButton } from './PrintScoreButton.tsx';
import { EditScoreButton } from './sheet/EditScoreButton.tsx';

// Instruments that usually live in the "Outros" track.
const OTHER_INSTRUMENTS: InstrumentId[] = ['flauta', 'violino', 'saxSoprano', 'saxAlto', 'saxTenor', 'saxBaritono', 'clarinete', 'trompete', 'trompa', 'trombone', 'violoncelo'];

const SENSITIVITY = [
  ['Normal', 'Só as notas bem claras.'],
  ['Um pouco mais', 'Pega notas um pouco mais fracas.'],
  ['Alta', 'Pega notas mais fracas e mais curtas. Pode trazer algumas notas a mais.'],
  ['Muito alta', 'Pega quase tudo, até notas rápidas. Revise as notas a mais.'],
  ['Máxima', 'Pega o máximo de notas, até as bem fracas e curtinhas. Espere várias notas a mais para apagar.'],
] as const;

export const StudioScores = ({ song, analysis, chart, tracks, active, waiting, onBusyChange, onGoToChords }: {
  song: Song; analysis?: Analysis; chart?: Chart; tracks?: StemsRecord['tracks']; active: boolean; waiting: boolean; onBusyChange?: (busy: boolean) => void; onGoToChords?: () => void;
}) => {
  const [type, setType] = useState<ScoreType>('melody');
  // Per part: who reads it (real pitch by default, or a transposing instrument) and the octave move.
  const [looks, setLooks] = useState<Partial<Record<ScoreType, LineLook>>>({});
  const look = looks[type] ?? {};
  const hasChords = !!analysis?.chords.some(c => c.raw !== 'N' && c.raw !== 'X');
  const setLook = (patch: LineLook) => setLooks(all => ({ ...all, [type]: { ...all[type], ...patch } }));
  const [score, setScore] = useState<StudioScore>();
  const [progress, setProgress] = useState<ScoreProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const scoreCache = useRef<StudioScore | undefined>(undefined);
  const scoreTracks = useRef(tracks);
  const epoch = useRef(0);
  const ready = scoreTracks.current === tracks && studioScoreReady(score, type);
  const documents = useMemo(() => {
    const starts = chartLineStarts(chart, analysis?.lyrics?.lines);
    const lyrics = chart ? lyricTexts(chart.chordPro).map((text, i) => ({ time: starts[i] ?? 0, text })) : analysis?.lyrics?.lines.map(l => ({ time: l.start, text: l.text }));
    return Object.fromEntries(SCORE_TYPES.flatMap(part => {
      if (scoreTracks.current !== tracks || !studioScoreReady(score, part.type)) return [];
      const xml = buildScoreXml(part.type, song, analysis, score, { lyrics, ...looks[part.type] });
      return xml ? [[part.type, xml]] : [];
    }));
  }, [song, analysis, chart, score, tracks, looks]);
  const xml = documents[type] ?? null;
  // The notes of the score on screen, played on their own with the cursor following them.
  const cursor = useRef<ScoreCursor | null>(null);
  const noSong = useRef<PlayerControls | null>(null);
  const scorePlayer = useRef<ScorePlayerHandle | null>(null);
  const events = useMemo(() => scoreSynthEvents(type, score, undefined, looks[type] ?? {}, analysis), [type, score, looks, analysis]);
  const grid = useMemo(() => (score ? scoreGrid(type, analysis, score) : null), [type, analysis, score]);
  const skipTicks = useMemo(() => (xml ? skipTicksOf(xml) : 0), [xml]);
  const readyCount = Object.keys(documents).length;
  useEffect(() => { setSavedId(null); }, [documents]);
  // Only the tracks this separation produced (the light 4 tracks have no guitar or piano).
  const parts = SCORE_TYPES.filter(t => !tracks?.length || SCORE_TRACKS[t.type].some(name => tracks.some(track => track.name === name)));
  useEffect(() => { if (!parts.some(t => t.type === type)) setType(parts[0]?.type ?? 'melody'); }, [parts, type]);
  const info = SCORE_TYPES.find(t => t.type === type)!;
  useEffect(() => {
    scoreTracks.current = tracks; scoreCache.current = undefined; epoch.current++;
    setScore(undefined); setError(null); setProgress(null); setSavedId(null); setSaving(false);
    return () => { epoch.current++; controller.current?.abort(); controller.current = null; };
  }, [tracks]);
  useEffect(() => { onBusyChange?.(!!progress); return () => onBusyChange?.(false); }, [!!progress, onBusyChange]);
  useEffect(() => { if (waiting) controller.current?.abort(); }, [waiting]);
  // Note detection for the next processing: 0 = Basic Pitch's thresholds; higher levels catch weaker and shorter notes.
  const [sensitivity, setSensitivity] = useState(0);
  const generate = async (fresh = false) => {
    if (!tracks?.length || controller.current || waiting) return;
    const abort = new AbortController(); controller.current = abort;
    setError(null); setSavedId(null); setProgress({ stage: 'decode', done: 0, total: 1 });
    try {
      const result = await generateStudioScore(type, song, tracks, scoreCache.current, p => { if (!abort.signal.aborted) setProgress(p); }, abort.signal, { sensitivity, fresh });
      if (!abort.signal.aborted) { scoreCache.current = result; setScore(result); }
    } catch (e) { if (!abort.signal.aborted) setError(e instanceof Error ? e.message : 'Não foi possível gerar esta partitura.'); }
    finally { if (controller.current === abort) { controller.current = null; setProgress(null); } }
  };
  return <div>
    <div className="flex items-center gap-3">
      <div className="min-w-0 flex-1"><ScrollStrip role="tablist" label="Instrumentos da partitura" selected={type} onKeyDown={rovingKeys} innerClassName="gap-2">
        {parts.map(t => <button key={t.type} type="button" role="tab" aria-selected={type === t.type} aria-controls="studio-score-view" disabled={!!progress || saving} onClick={() => { setType(t.type); setError(null); }} className={`min-h-11 whitespace-nowrap rounded-xl px-4 text-sm disabled:opacity-50 ${type === t.type ? 'bg-primary/20 text-chord' : 'bg-surface text-muted-foreground'}`}>{t.label}{studioScoreReady(score, t.type) && <span className="ml-2 text-primary" aria-label="Pronta">✓</span>}</button>)}
      </ScrollStrip></div>
      <Button className="shrink-0" disabled={!readyCount || saving || !!progress || !!savedId || waiting} onClick={() => { if (!score) return; const currentEpoch = epoch.current; setSaving(true); setError(null); const grids = Object.fromEntries(SCORE_TYPES.flatMap(part => { const grid = documents[part.type] ? scoreGrid(part.type, analysis, score) : null; return grid ? [[part.type, grid]] : []; })); void saveStudioScores(song, score, documents, grids, type).then(s => { if (epoch.current === currentEpoch) setSavedId(s.id); }).catch(e => { if (epoch.current === currentEpoch) setError(e instanceof Error ? e.message : 'Não foi possível salvar. As partituras continuam nesta sessão.'); }).finally(() => { if (epoch.current === currentEpoch) setSaving(false); }); }}><Save className="size-4" /><span>{saving ? 'Salvando…' : savedId ? 'Partituras salvas' : 'Salvar partituras'}{!saving && !savedId && readyCount > 0 ? ` (${readyCount})` : ''}</span></Button>
    </div>
    <p className="mt-3 rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">Para editar, salve as partituras: elas vão para a sua lista de Partituras, onde você abre, edita e guarda quando quiser.</p>
    <p className="mt-3 text-sm text-muted-foreground">{type === 'choir' ? 'Divisão SATB estimada a partir da voz separada; revise os naipes antes de usar.' : info.hint}</p>
    {waiting || !tracks?.length ? <ProcessCard className="mt-5" title={`Partitura de ${info.label.toLowerCase()}`} text="Escreve as notas a partir da faixa separada. Leva alguns minutos." action="Processar partitura" ready={false} separating={waiting} /> : <>
      {progress && <div className="mt-5" role="status"><p className="text-sm">{progress.stage === 'decode' ? 'Preparando a faixa…' : progress.stage === 'models' ? 'Carregando modelo de notas…' : `Identificando notas… ${progress.done} de ${progress.total}`}</p><ProgressBar fraction={progress.total ? progress.done / progress.total : undefined} /><Button className="mt-2" variant="ghost" onClick={() => { controller.current?.abort(); setError('Geração cancelada. Você pode tentar novamente.'); }}>Cancelar</Button></div>}
      {progress && <ScoreSkeleton />}
      {!progress && <div className="mt-4 text-sm">
        <label htmlFor="score-sensitivity" className="flex items-center justify-between gap-2"><span className="text-muted-foreground">Sensibilidade da escrita</span><span className="font-semibold text-chord">{SENSITIVITY[sensitivity]![0]}</span></label>
        <input id="score-sensitivity" type="range" min={0} max={4} step={1} value={sensitivity} aria-valuetext={SENSITIVITY[sensitivity]![0]} onChange={e => setSensitivity(Number(e.target.value))} className="mt-2 w-full accent-[var(--primary)]" />
        <span className="mt-1 block text-xs text-muted-foreground">{SENSITIVITY[sensitivity]![1]}</span>
      </div>}
      {!hasChords && !progress && type !== 'drums' && <div className="mt-4 rounded-xl border border-primary/30 bg-primary/5 p-3 text-sm">
          <p>Processe os acordes para a partitura ganhar o tom da música e a cifra em cada compasso{isLinePart(type) ? ', e para as notas se encaixarem no tom' : ''}.</p>
          {onGoToChords && <Button className="mt-2" variant="outline" onClick={onGoToChords}>Ir para Acordes</Button>}
        </div>}
      {error && <p className="mt-4 text-sm text-danger" role="alert">{error}</p>}
      {!ready && !progress && <ProcessCard className="mt-5" title={`Partitura de ${info.label.toLowerCase()}`} text="Escreve as notas a partir da faixa separada. Leva alguns minutos." action="Processar partitura" ready onClick={() => void generate()} />}
      {xml && score && <>
        {isLinePart(type) && <div className="mt-4 flex flex-wrap items-end gap-4">
        {type !== 'bass' && <div className="min-w-0 flex-1 text-sm font-semibold">Instrumento
          <SheetSelect label="Instrumento da partitura" title="Para qual instrumento?" value={look.instrument ?? ''} onChange={(v) => setLook({ instrument: (v as InstrumentId | '') || undefined })} className="mt-1 min-h-11 w-full max-w-sm rounded-xl font-normal"
            options={[{ value: '', label: 'Automático (som real)', hint: type === 'melody' ? 'Como a voz soa, em clave de sol' : 'Clave pela região das notas' }, ...OTHER_INSTRUMENTS.map((id) => ({ value: id, label: INSTRUMENTS[id].name, hint: INSTRUMENTS[id].transpose % 12 ? 'Pauta transposta para o instrumento' : `Som real, clave de ${INSTRUMENTS[id].clef === 'bass' ? 'fá' : 'sol'}` }))]} />
        </div>}
        <div className="text-sm font-semibold">Oitava
          <span className="mt-1 flex items-center rounded-xl border border-border font-normal" role="group" aria-label="Oitava da partitura">
            <button type="button" aria-label="Uma oitava abaixo" disabled={(look.octave ?? 0) <= -2} onClick={() => setLook({ octave: (look.octave ?? 0) - 1 })} className="inline-flex size-11 items-center justify-center disabled:opacity-40"><Minus className="size-4" /></button>
            <span className="min-w-16 text-center text-xs font-semibold tabular-nums" aria-live="polite">{look.octave ? `${look.octave > 0 ? '+' : '−'}${Math.abs(look.octave)} oitava` : 'Original'}</span>
            <button type="button" aria-label="Uma oitava acima" disabled={(look.octave ?? 0) >= 2} onClick={() => setLook({ octave: (look.octave ?? 0) + 1 })} className="inline-flex size-11 items-center justify-center disabled:opacity-40"><Plus className="size-4" /></button>
          </span>
        </div>
        <div className="flex w-full flex-wrap gap-2 font-normal" role="group" aria-label="Ajustes da escrita">
          {([['snap', 'Encaixar no tom e nos acordes', look.snap !== false, !hasChords], ['clean', 'Leitura apurada', !!look.clean, false]] as const).map(([key, label, on, off]) => <button key={key} type="button" aria-pressed={on && !off} disabled={off} onClick={() => setLook({ [key]: !on })} className={`min-h-9 rounded-full border px-3 text-sm disabled:opacity-50 ${on && !off ? 'border-primary bg-primary/15 font-semibold text-chord' : 'border-border text-muted-foreground hover:bg-muted'}`}>{label}</button>)}
          <span className="w-full text-xs text-muted-foreground">{hasChords ? 'Encaixar: nota fora do tom e do acorde vai para a nota certa mais próxima (meio tom). ' : ''}Leitura apurada: junta notas picadas, corrige saltos de oitava soltos e tira notas fantasmas.</span>
        </div>
        </div>}
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => downloadText(xml, `${song.title} (${info.label}).musicxml`, 'application/vnd.recordare.musicxml+xml')}><Download className="size-4" /> Exportar MusicXML</Button>
          <PrintScoreButton xml={xml} title={`${song.title} — ${info.label}`} />
          <EditScoreButton type={type} song={song} analysis={analysis} score={score} look={look} />
          <Button variant="outline" disabled={!!progress} onClick={() => void generate(true)} title="Escreve esta partitura de novo, com a sensibilidade escolhida"><RotateCcw className="size-4" /> Processar de novo</Button>
        </div>
        {savedId && <p className="mt-3 text-sm" role="status">Todas as partes prontas foram salvas sem áudio. <Link to={`/?aba=partituras`} className="text-chord underline">Ver na biblioteca</Link> · <Link to={`/musica/${savedId}/partitura`} className="text-chord underline">Abrir partituras</Link></p>}
        <p className="mt-3 text-xs text-muted-foreground">Rascunho em 4/4, com andamento estimado quando não informado. Confira notas, ritmo e compasso.</p>
        {/* Pinned above the studio tabs, so it can be paused while scrolling through the score. */}
        {active && grid && events.length > 0 && <ScorePlayer key={type} scoreOnly placement="fixed inset-x-4 bottom-[calc(env(safe-area-inset-bottom)+6rem)] z-30 mx-auto max-w-lg shadow-lg" events={events} grid={grid} skipTicks={skipTicks} cursorRef={cursor} songPlayer={noSong} handle={scorePlayer} onWithMusic={() => undefined} />}
        {active && <div className="pb-48"><ScoreView key={type} xml={xml} cursorRef={cursor} /></div>}
      </>}
    </>}
  </div>;
};
