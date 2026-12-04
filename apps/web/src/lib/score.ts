import {
  BASIC_PITCH,
  type ChordSegment,
  type Grid,
  type KeyResult,
  type NoteEvent,
  buildChoirXml,
  buildDrumXml,
  buildGrid,
  buildMusicXml,
  buildPianoXml,
  chordsToHarmony,
  detectDrumHits,
  estimateTempo,
  keyFifths,
  quantize,
  splitVoices,
  tickAt,
  toDisplayLabel,
  VOICE_PARTS,
} from '@will-music/engine';
import { chordNotes } from './chordNotation.ts';
import type { TranscriptionRequest, TranscriptionResponse } from '../worker/transcription.worker.ts';
import { type ScoreRecord, type Song, db, now } from './db.ts';
import { getStems } from './stems.ts';
import { INSTRUMENTS, type InstrumentId, writtenFifths, writtenOffset } from './sheet/instruments.ts';
import { toSynthEvents } from './synth.ts';
import type { VoicePart } from '@will-music/engine';

export type ScoreProgress = { stage: 'decode' | 'models' | 'notes'; done: number; total: number };

/** The kinds of score the app writes. */
export type ScoreType = 'melody' | 'guitar' | 'keys' | 'drums' | 'choir' | 'bass' | 'other';
export const SCORE_TYPES: { type: ScoreType; label: string; hint: string }[] = [
  // One score per separated track, written the way that instrument reads (the choir is a second way to write the voice).
  { type: 'melody', label: 'Voz', hint: 'A linha da voz com a cifra por cima. Escolha o instrumento se a melodia for tocada (sax, trompete…).' },
  { type: 'drums', label: 'Bateria', hint: 'Bumbo, caixa e chimbal. Precisa da faixa de bateria separada.' },
  { type: 'bass', label: 'Baixo', hint: 'A linha do baixo em clave de fá, com a cifra por cima.' },
  { type: 'guitar', label: 'Violão / Guitarra', hint: 'A linha do violão ou da guitarra em pauta e tablatura, com as casas de cada nota.' },
  { type: 'keys', label: 'Piano / Teclado', hint: 'Clave de sol e clave de fá, com a armadura do tom.' },
  { type: 'other', label: 'Outros', hint: 'A linha que mais se destaca na faixa (metais, sax, cordas, sintetizadores…) em uma pauta. Escolha o instrumento para a pauta sair transposta.' },
  { type: 'choir', label: 'Coral (SATB)', hint: 'Soprano, contralto, tenor e baixo, com a letra. Cada naipe tem uma guia com som de piano.' },
];

export const getScore = (songId: string): Promise<ScoreRecord | undefined> => db.scores.get(songId);
export const saveScore = async (score: ScoreRecord): Promise<void> => {
  await db.scores.put(score);
};

/** Delete the saved score; source songs with audio/charts keep their own data. */
export const deleteSavedScore = async (songId: string): Promise<void> => {
  await db.transaction('rw', db.scores, db.songs, db.audio, db.charts, db.analyses, async () => {
    const score = await db.scores.get(songId);
    if (!score) return;
    const hasOtherData = (await db.audio.where(':id').equals(songId).count()) > 0
      || (await db.charts.where('songId').equals(songId).count()) > 0
      || (await db.analyses.where('songId').equals(songId).count()) > 0;
    await db.scores.delete(songId);
    if (score.savedType && !hasOtherData) await db.songs.delete(songId);
  });
};

/** A usable tempo: the given one when it is plausible (40–240 BPM), else an estimate from the onsets. */
export const safeBpm = (bpm: number | undefined, notes: readonly { start: number }[]): number =>
  bpm !== undefined && Number.isFinite(bpm) && bpm >= 40 && bpm <= 240 ? Math.round(bpm) : estimateTempo(notes.map((n) => n.start));

type AnalysisLike = { key: KeyResult; chords: ChordSegment[] } | undefined;

const usableChords = (analysis: AnalysisLike) => (analysis?.chords ?? []).filter((c) => c.raw !== 'N' && c.raw !== 'X');

/** Builds the lead sheet (melody + chords, optionally guitar tab) from the stored melody. */
export const buildSongScore = (song: Pick<Song, 'title' | 'artist'>, analysis: AnalysisLike, score: ScoreRecord, opts: { tab: boolean; bpm?: number; clef?: 'treble' | 'bass'; keyText?: string }): string => {
  const bpm = safeBpm(opts.bpm ?? score.bpm, score.notes);
  const chords = analysis?.chords ?? [];
  const grid = buildGrid(bpm, score.notes.map((n) => n.start), usableChords(analysis).map((c) => c.start));
  return buildMusicXml({ title: song.title, artist: song.artist, bpm, key: analysis?.key, notes: quantize(score.notes, grid), harmonies: chordsToHarmony(chords, grid), tab: opts.tab, clef: opts.clef, keyText: opts.keyText ?? keyText(analysis, analysis) });
};

/** Whether the stored score already has what a type needs. */
export const hasScoreType = (score: ScoreRecord | undefined, type: ScoreType): boolean =>
  !!score &&
  (score.documents ? !!score.documents[type] : (type === 'bass' || type === 'other'
    ? !!score[type]?.notes.length
    : type === 'keys'
    ? !!score.piano?.notes.length
    : type === 'drums'
      ? !!score.drums?.hits.length
      : type === 'choir'
        ? !!score.choir && VOICE_PARTS.some((v) => score.choir!.voices[v].length > 0)
        : type === 'guitar' ? !!(score.guitar?.notes.length || score.notes.length) : score.notes.length > 0));

/** The tempo grid a score type is written on: the same one buildScoreXml uses, so song time maps onto the drawing. */
export const scoreGrid = (type: ScoreType, analysis: AnalysisLike, score: ScoreRecord | undefined): Grid | null => {
  if (!score || !hasScoreType(score, type)) return null;
  if (score.documents?.[type] && score.documentGrids?.[type]) return score.documentGrids[type]!;
  if (score.documents?.[type] && score.documentGrid) return score.documentGrid;
  const chordStarts = usableChords(analysis).map((c) => c.start);
  const onsets =
    type === 'bass' || type === 'other'
      ? score[type]!.notes.map((n) => n.start)
      : type === 'choir'
      ? VOICE_PARTS.flatMap((v) => score.choir!.voices[v]).map((n) => n.start)
      : type === 'keys'
        ? score.piano!.notes.map((n) => n.start)
        : type === 'drums'
          ? score.drums!.hits.map((h) => h.time)
          : (type === 'guitar' ? score.guitar?.notes ?? score.notes : score.notes).map((n) => n.start);
  return buildGrid(safeBpm(score.bpm, onsets.map((start) => ({ start }))), onsets, chordStarts);
};

/** MusicXML for one score type, or null when that part has not been transcribed yet. */
export const buildScoreXml = (
  type: ScoreType,
  song: Pick<Song, 'title' | 'artist'>,
  analysis: AnalysisLike,
  score: ScoreRecord | undefined,
  extra: { lyrics?: readonly { time: number; text: string }[] } & LineLook = {},
): string | null => {
  if (score?.documents?.[type]) return score.documents[type]!;
  if (!score || !hasScoreType(score, type)) return null;
  if (isLinePart(type)) {
    const written = writtenLine(type, analysis, score, extra);
    // The bass stays in bass clef; the voice keeps the treble clef unless an instrument is chosen.
    const clef = type === 'bass' ? 'bass' : type === 'other' || extra.instrument ? written.clef : undefined;
    return buildSongScore(song, written.analysis, { ...score, notes: written.notes }, { tab: false, clef, keyText: keyText(analysis, written.analysis) });
  }
  if (type === 'guitar') return buildSongScore(song, analysis, score.guitar ? { ...score, notes: score.guitar.notes } : score, { tab: true });
  const grid = scoreGrid(type, analysis, score)!;
  const bpm = grid.bpm;
  if (type === 'choir') {
    const voices = score.choir!.voices;
    return buildChoirXml({
      title: song.title,
      artist: song.artist,
      bpm,
      key: analysis?.key,
      voices: { S: quantize(voices.S, grid), A: quantize(voices.A, grid), T: quantize(voices.T, grid), B: quantize(voices.B, grid) },
      harmonies: chordsToHarmony(analysis?.chords ?? [], grid),
      lyrics: (extra.lyrics ?? []).filter((l) => l.text.trim()).map((l) => ({ tick: tickAt(grid, l.time), text: l.text })),
    });
  }
  if (type === 'keys') {
    const notes = score.piano!.notes;
    return buildPianoXml({ title: song.title, artist: song.artist, bpm, key: analysis?.key, notes: quantizePoly(notes, grid), harmonies: chordsToHarmony(analysis?.chords ?? [], grid) });
  }
  const hits = score.drums!.hits;
  return buildDrumXml({ title: song.title, artist: song.artist, bpm, hits: hits.map((h) => ({ tick: tickAt(grid, h.time), kind: h.kind })) });
};

/** Polyphonic quantization: every note keeps its own start and length on the grid (no monophonic cut). */
const quantizePoly = (notes: readonly NoteEvent[], grid: ReturnType<typeof buildGrid>) =>
  notes.map((n) => {
    const start = tickAt(grid, n.start);
    return { pitch: n.pitch, start, dur: Math.max(1, tickAt(grid, n.end) - start) };
  });

export const decodeMono = async (blob: Blob, rate: number): Promise<Float32Array> => {
  const context = new OfflineAudioContext(1, 1, rate);
  const buffer = await context.decodeAudioData(await blob.arrayBuffer());
  const out = new Float32Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < out.length; i++) out[i] = out[i]! + data[i]! / buffer.numberOfChannels;
  }
  return out;
};

export const runWorker = (pcm: Float32Array, poly: boolean, onProgress: (p: ScoreProgress) => void, signal?: AbortSignal, sensitivity = 0): Promise<{ notes: NoteEvent[]; model: string }> =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new DOMException('Cancelado', 'AbortError')); return; }
    const worker = new Worker(new URL('../worker/transcription.worker.ts', import.meta.url), { type: 'module' });
    const cleanup = () => { worker.terminate(); signal?.removeEventListener('abort', abort); };
    const abort = () => { cleanup(); reject(new DOMException('Cancelado', 'AbortError')); };
    signal?.addEventListener('abort', abort, { once: true });
    worker.onmessage = (event: MessageEvent<TranscriptionResponse>) => {
      const msg = event.data;
      if (msg.type === 'progress') return onProgress(msg);
      cleanup();
      if (msg.type === 'result') resolve(msg);
      else reject(new Error(msg.message));
    };
    worker.onerror = (e) => {
      cleanup();
      reject(new Error(e.message || 'A transcrição das notas falhou.'));
    };
    const request: TranscriptionRequest = { type: 'transcribe', pcm, poly, sensitivity };
    try { worker.postMessage(request, [pcm.buffer]); } catch (error) { cleanup(); reject(error); }
  });

/** Merges a newly transcribed part into the stored score, keeping the other parts. */
const store = async (song: Song, patch: Partial<ScoreRecord>, onsets: readonly { start: number }[]): Promise<ScoreRecord> => {
  const existing = await getScore(song.id);
  const score: ScoreRecord = {
    songId: song.id,
    notes: [],
    bpm: existing?.bpm ?? safeBpm(song.tempo, onsets),
    source: 'mix',
    model: '',
    createdAt: now(),
    ...existing,
    ...patch,
  };
  await saveScore(score);
  return score;
};

/** Transcribes the melody (from the separated lead vocal when there is one) and stores it. */
export const transcribeMelody = async (song: Song, onProgress: (p: ScoreProgress) => void): Promise<ScoreRecord> => {
  onProgress({ stage: 'decode', done: 0, total: 1 });
  const tracks = (await getStems(song.id))?.tracks ?? [];
  const lead = tracks.find((t) => t.name === 'lead') ?? tracks.find((t) => t.name === 'vocals');
  const blob = lead?.blob ?? (await db.audio.get(song.id))?.blob;
  if (!blob) throw new Error('Esta música não tem áudio para transcrever.');
  const { notes, model } = await runWorker(await decodeMono(blob, BASIC_PITCH.SAMPLE_RATE), false, onProgress);
  if (notes.length === 0) throw new Error('Nenhuma nota clara foi encontrada neste áudio.');
  return store(song, { notes, source: lead ? 'lead' : 'mix', model, createdAt: now() }, notes);
};

/** Keyboard part: every note of the piano track (or the accompaniment, or the whole song). */
export const transcribeKeys = async (song: Song, onProgress: (p: ScoreProgress) => void): Promise<ScoreRecord> => {
  onProgress({ stage: 'decode', done: 0, total: 1 });
  const tracks = (await getStems(song.id))?.tracks ?? [];
  const pick = ['piano', 'other', 'instrumental'].map((n) => tracks.find((t) => t.name === n)).find(Boolean);
  const blob = pick?.blob ?? (await db.audio.get(song.id))?.blob;
  if (!blob) throw new Error('Esta música não tem áudio para transcrever.');
  const { notes } = await runWorker(await decodeMono(blob, BASIC_PITCH.SAMPLE_RATE), true, onProgress);
  // Very low and very high notes are mostly bass and cymbal leakage on a piano part.
  const keys = notes.filter((n) => n.pitch >= 33 && n.pitch <= 96);
  if (keys.length === 0) throw new Error('Nenhuma nota clara de teclado foi encontrada.');
  return store(song, { piano: { notes: keys, source: pick?.name ?? 'mix' } }, keys);
};

/** Bass line: the melody line of the bass track (or of the whole song). */
export const transcribeBass = async (song: Song, onProgress: (p: ScoreProgress) => void): Promise<ScoreRecord> => {
  onProgress({ stage: 'decode', done: 0, total: 1 });
  const pick = ((await getStems(song.id))?.tracks ?? []).find((t) => t.name === 'bass');
  const blob = pick?.blob ?? (await db.audio.get(song.id))?.blob;
  if (!blob) throw new Error('Esta música não tem áudio para transcrever.');
  const { notes } = await runWorker(await decodeMono(blob, BASIC_PITCH.SAMPLE_RATE), false, onProgress);
  const low = notes.filter((n) => n.pitch <= 67);
  if (low.length === 0) throw new Error('Nenhuma nota clara de baixo foi encontrada.');
  return store(song, { bass: { notes: low, source: pick?.name ?? 'mix' } }, low);
};

/** The rest of the band: the line that stands out in the "other" track (horns, sax, strings…), on one staff. */
export const transcribeOther = async (song: Song, onProgress: (p: ScoreProgress) => void): Promise<ScoreRecord> => {
  onProgress({ stage: 'decode', done: 0, total: 1 });
  const pick = ((await getStems(song.id))?.tracks ?? []).find((t) => t.name === 'other');
  if (!pick) throw new Error('Esta partitura precisa da faixa "Outros": separe a música em faixas antes.');
  const { notes } = await runWorker(await decodeMono(pick.blob, BASIC_PITCH.SAMPLE_RATE), false, onProgress);
  const kept = notes.filter((n) => n.pitch >= 33 && n.pitch <= 96);
  if (kept.length === 0) throw new Error('Nenhuma nota clara foi encontrada nesta faixa.');
  return store(song, { other: { notes: kept, source: pick.name } }, kept);
};

export const DRUMS_NEED_STEMS = 'A partitura de bateria precisa da faixa de bateria: abra os controles do player e separe em 4, 6 faixas ou na completa.';

/** Drum part from the separated drum track. */
export const transcribeDrums = async (song: Song, onProgress: (p: ScoreProgress) => void): Promise<ScoreRecord> => {
  onProgress({ stage: 'decode', done: 0, total: 1 });
  const sets = await db.stemSets.where('songId').equals(song.id).toArray();
  const drums = sets.flatMap((s) => s.tracks).find((t) => t.name === 'drums');
  if (!drums) throw new Error(DRUMS_NEED_STEMS);
  const rate = 22050;
  const pcm = await decodeMono(drums.blob, rate);
  onProgress({ stage: 'notes', done: 0, total: 1 });
  const hits = detectDrumHits(pcm, rate);
  if (hits.length === 0) throw new Error('Nenhuma batida clara foi encontrada na faixa de bateria.');
  return store(song, { drums: { hits } }, hits.map((h) => ({ start: h.time })));
};

export const CHOIR_NEEDS_STEMS = 'A partitura de coral precisa da voz separada: abra os controles do player e separe as faixas (qualquer tipo serve).';

/** Choir parts: every note heard in the separated voices, split into soprano, alto, tenor and bass. */
export const transcribeChoir = async (song: Song, onProgress: (p: ScoreProgress) => void): Promise<ScoreRecord> => {
  onProgress({ stage: 'decode', done: 0, total: 1 });
  const tracks = (await getStems(song.id))?.tracks ?? [];
  const voiceTracks = tracks.filter((t) => t.name === 'lead' || t.name === 'backing' || t.name === 'vocals');
  if (!voiceTracks.length) throw new Error(CHOIR_NEEDS_STEMS);
  const parts = await Promise.all(voiceTracks.map((t) => decodeMono(t.blob, BASIC_PITCH.SAMPLE_RATE)));
  const pcm = new Float32Array(Math.max(...parts.map((p) => p.length)));
  for (const p of parts) for (let i = 0; i < p.length; i++) pcm[i] = pcm[i]! + p[i]!;
  const { notes } = await runWorker(pcm, true, onProgress);
  const sung = notes.filter((n) => n.pitch >= 38 && n.pitch <= 86);
  if (!sung.length) throw new Error('Nenhuma nota clara foi encontrada nas vozes.');
  return store(song, { choir: { voices: splitVoices(sung), source: voiceTracks.map((t) => t.name).join('+') } }, sung);
};

export const TRANSCRIBE: Record<ScoreType, (song: Song, onProgress: (p: ScoreProgress) => void) => Promise<ScoreRecord>> = {
  melody: transcribeMelody,
  guitar: transcribeMelody,
  keys: transcribeKeys,
  drums: transcribeDrums,
  choir: transcribeChoir,
  bass: transcribeBass,
  other: transcribeOther,
};

export const downloadText = (text: string, fileName: string, type: string): void => {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

/** What the score synth plays for a type: the part on screen, at the real times heard in the song. */
export const scoreSynthEvents = (type: ScoreType, score: ScoreRecord | undefined, voices: ReadonlySet<VoicePart> = new Set(VOICE_PARTS), look?: LineLook, analysis?: AnalysisLike) =>
  look && score && isLinePart(type) && hasScoreType(score, type)
    // What the written part sounds like: the instrument's real pitch after the range fit and the octave move.
    ? toSynthEvents({ notes: writtenLine(type, analysis, score, look).notes.map((n) => ({ ...n, pitch: n.pitch - (type === 'bass' ? 0 : writtenOffset(look.instrument)) })) })
    : type === 'keys' || type === 'other'
    ? toSynthEvents({ notes: type === 'other' ? score?.other?.notes : score?.piano?.notes })
    : type === 'bass'
    ? toSynthEvents({ notes: score?.bass?.notes })
    : type === 'drums'
      ? toSynthEvents({ hits: score?.drums?.hits })
      : type === 'choir'
        ? toSynthEvents({ notes: VOICE_PARTS.filter((v) => voices.has(v)).flatMap((v) => score?.choir?.voices[v] ?? []) })
        : toSynthEvents({ notes: type === 'guitar' ? score?.guitar?.notes ?? score?.notes : score?.notes });

const ROOT_PC: Record<string, number> = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11 };
const ROOT_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
// Tonic of the major and of the minor key for each number of fifths (-7 to 7).
const MAJOR_BY_FIFTHS = ['Cb', 'Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#'];
const MINOR_BY_FIFTHS = ['Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#', 'G#', 'D#', 'A#'];
/** A chord label from the analysis ("A:min7") moved by some semitones; the quality and the bass degree stay. */
const shiftChord = (raw: string, semitones: number): string => {
  const [root = '', ...rest] = raw.split(':');
  const pc = ROOT_PC[root];
  return pc === undefined ? raw : [ROOT_NAMES[(((pc + semitones) % 12) + 12) % 12], ...rest].join(':');
};

/**
 * Puts a line inside an instrument's written range: first the whole line moves by octaves to where most notes
 * fit (the melody keeps its shape), then each note still outside moves by octaves to the nearest playable one.
 */
export const fitRange = (notes: readonly NoteEvent[], [low, high]: readonly [number, number]): NoteEvent[] => {
  let best = 0;
  let bestInside = -1;
  for (const k of [0, 1, -1, 2, -2, 3, -3]) {
    const inside = notes.filter((n) => n.pitch + 12 * k >= low && n.pitch + 12 * k <= high).length;
    if (inside > bestInside) { best = k; bestInside = inside; }
  }
  return notes.map((n) => {
    let pitch = n.pitch + 12 * best;
    while (pitch < low) pitch += 12;
    while (pitch > high) pitch -= 12;
    return pitch === n.pitch ? n : { ...n, pitch };
  });
};

/**
 * One melodic part written for an instrument: a transposing one (sax, trumpet, clarinet, horn) gets the notes, the
 * key and the chord names it reads; with no instrument the part stays in concert pitch. The clef is the
 * instrument's, or follows the notes (bass clef for a low line).
 */
export const forInstrument = (notes: readonly NoteEvent[], analysis: AnalysisLike, id: InstrumentId | undefined, octave = 0) => {
  const offset = writtenOffset(id);
  const shifted = offset ? notes.map((n) => ({ ...n, pitch: n.pitch + offset })) : [...notes];
  const fitted = id ? fitRange(shifted, INSTRUMENTS[id].range) : shifted;
  // The reader's own octave choice comes after the automatic fit, so it is never undone.
  const written = octave ? fitted.map((n) => ({ ...n, pitch: n.pitch + 12 * octave })) : fitted;
  const sorted = written.map((n) => n.pitch).sort((a, b) => a - b);
  const clef: 'treble' | 'bass' = id ? (INSTRUMENTS[id].clef === 'bass' ? 'bass' : 'treble') : (sorted[sorted.length >> 1] ?? 60) < 55 ? 'bass' : 'treble';
  if (!offset || !analysis) return { notes: written, analysis, clef };
  const fifths = writtenFifths(keyFifths(analysis.key), id);
  const minor = analysis.key.mode === 'minor';
  const root = (minor ? MINOR_BY_FIFTHS : MAJOR_BY_FIFTHS)[fifths + 7]!;
  return {
    notes: written,
    analysis: { key: { ...analysis.key, root, label: `${root} ${analysis.key.mode}` }, chords: analysis.chords.map((c) => ({ ...c, raw: c.raw === 'N' || c.raw === 'X' ? c.raw : shiftChord(c.raw, offset) })) },
    clef,
  };
};

/**
 * How a single-line part is written: for which instrument (none = real pitch), moved by how many octaves,
 * fitted to the key and chords (`snap`, on unless false) and cleaned up (`clean`, the "Leitura apurada").
 */
export type LineLook = { instrument?: InstrumentId; octave?: number; snap?: boolean; clean?: boolean };
/** Single-line parts that can move by octaves; the voice and "Outros" can also be written for an instrument. */
export const isLinePart = (type: ScoreType): type is 'melody' | 'bass' | 'other' => type === 'melody' || type === 'bass' || type === 'other';
export const writtenLine = (type: 'melody' | 'bass' | 'other', analysis: AnalysisLike, score: ScoreRecord, look: LineLook) =>
  forInstrument(lineNotes(type === 'melody' ? score.notes : score[type]?.notes ?? [], analysis, look), analysis, type === 'bass' ? undefined : look.instrument, look.octave);

/** The heard line, optionally cleaned and fitted to the harmony, still at real pitch. */
const lineNotes = (notes: readonly NoteEvent[], analysis: AnalysisLike, look: LineLook): readonly NoteEvent[] => {
  const clean = look.clean ? cleanLine(notes) : notes;
  return look.snap === false ? clean : fitHarmony(clean, analysis);
};

const keyName = (key: KeyResult) => `${key.root}${key.mode === 'minor' ? 'm' : ''}`;
/** "Tom: D", or "Tom: D · na pauta: E" for a transposing instrument. */
const keyText = (heard: AnalysisLike, written: AnalysisLike) =>
  heard?.key ? `Tom: ${keyName(heard.key)}${written?.key && keyName(written.key) !== keyName(heard.key) ? ` · na pauta: ${keyName(written.key)}` : ''}` : undefined;

const MAJOR_STEPS = [0, 2, 4, 5, 7, 9, 11];
// Natural minor plus the raised 7th, so the leading tone of a minor key is not "corrected".
const MINOR_STEPS = [0, 2, 3, 5, 7, 8, 10, 11];

/**
 * A note outside both the key and the chord sounding under it is almost always a detection slip of a semitone:
 * it moves a semitone to a chord tone, or else to a note of the key. Notes in the key or in the chord stay.
 */
export const fitHarmony = (notes: readonly NoteEvent[], analysis: AnalysisLike): NoteEvent[] => {
  const root = analysis?.key ? ROOT_PC[analysis.key.root] : undefined;
  if (!analysis || root === undefined) return [...notes];
  const scale = new Set((analysis.key.mode === 'minor' ? MINOR_STEPS : MAJOR_STEPS).map((s) => (root + s) % 12));
  const chords = usableChords(analysis).map((c) => ({ ...c, tones: new Set(chordNotes(toDisplayLabel(c.raw)) ?? []) }));
  return notes.map((n) => {
    const tones = chords.find((c) => c.start <= n.start && n.start < c.end)?.tones ?? new Set<number>();
    const pc = (p: number) => ((p % 12) + 12) % 12;
    if (scale.has(pc(n.pitch)) || tones.has(pc(n.pitch))) return n;
    const near = [n.pitch - 1, n.pitch + 1];
    const pitch = near.find((p) => tones.has(pc(p))) ?? near.find((p) => scale.has(pc(p)));
    return pitch === undefined ? n : { ...n, pitch };
  });
};

/**
 * "Leitura apurada": a same note cut in pieces becomes one, a lone note an octave away from both neighbours comes
 * back to their octave (a common detection slip), and short quiet blips are dropped.
 */
export const cleanLine = (notes: readonly NoteEvent[]): NoteEvent[] => {
  const sorted = [...notes].sort((a, b) => a.start - b.start);
  const merged: NoteEvent[] = [];
  for (const n of sorted) {
    const prev = merged.at(-1);
    if (prev && prev.pitch === n.pitch && n.start - prev.end < 0.08) merged[merged.length - 1] = { ...prev, end: Math.max(prev.end, n.end), velocity: Math.max(prev.velocity, n.velocity) };
    else merged.push(n);
  }
  const fixed = merged.map((n, i) => {
    const a = merged[i - 1]; const b = merged[i + 1];
    if (!a || !b || Math.abs(a.pitch - b.pitch) > 7) return n;
    const mid = (a.pitch + b.pitch) / 2;
    const shift = n.pitch - mid >= 10 ? -12 : mid - n.pitch >= 10 ? 12 : 0;
    return shift ? { ...n, pitch: n.pitch + shift } : n;
  });
  const mean = fixed.reduce((s, n) => s + n.velocity, 0) / Math.max(1, fixed.length);
  return fixed.filter((n) => n.end - n.start >= 0.08 || n.velocity >= mean);
};
