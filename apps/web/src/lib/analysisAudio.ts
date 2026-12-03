import { downmixMean } from '@will-music/engine';
import { type StemsRecord } from './db.ts';
import { decodeForAnalysis } from './decode.ts';
import { getSessionStems, setSessionStems } from './sessionStems.ts';
import { hasUsableWebGpu, listStemSets, rememberSixTracksFailed, separateSong, sixTracksFailedHere, type SeparationProgress } from './stems.ts';
import { isMobileStudio } from './studioDevice.ts';

/** True when the desktop analysis will separate this song (no track set yet; without WebGPU the light 4 tracks run). */
export const separationNeeded = async (songId: string): Promise<boolean> => {
  if (isMobileStudio()) return false;
  return !(getSessionStems(songId) ?? (await listStemSets(songId)).find((set) => set.mode === 'six'));
};

export const prepareAnalysisStems = async (
  songId: string,
  progress: (p: SeparationProgress) => void,
  signal?: AbortSignal,
  /** The audio already decoded at the separation rate (decodeStudioAudio), so it is not decoded again. */
  decoded?: { planar: Float32Array; samples: number },
): Promise<{ stems?: StemsRecord; warning?: string; notice?: string }> => {
  signal?.throwIfAborted();
  if (isMobileStudio()) return {};
  const existing = getSessionStems(songId) ?? (await listStemSets(songId)).find((set) => set.mode === 'six');
  if (existing) return { stems: existing };
  // The light 4 tracks: on the GPU if it works, else on the processor's cores.
  const light = async (notice: string) => {
    const audio = decoded;
    const result = await separateSong(songId, progress, { mode: 'four', persist: false, signal, ...(audio ? { decode: async () => audio } : {}) });
    setSessionStems(songId, result.record);
    return { stems: result.record, notice };
  };
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter: () => Promise<unknown> } }).gpu;
  if (!(await hasUsableWebGpu(gpu))) return light('Sem placa de vídeo compatível: separado em 4 faixas (modo leve), no processador.');
  if (sixTracksFailedHere()) return light('As 6 faixas não rodam neste aparelho: separado em 4 faixas (modo leve). Para tentar as 6 de novo, use a aba Faixas.');
  signal?.throwIfAborted();
  try {
    const audio = decoded;
    const result = await separateSong(songId, progress, { mode: 'six', persist: false, signal, ...(audio ? { decode: async () => audio } : {}) });
    setSessionStems(songId, result.record);
    return { stems: result.record };
  } catch (error) {
    signal?.throwIfAborted();
    console.warn('As 6 faixas não rodaram; tentando 4 faixas (modo leve)', error);
    rememberSixTracksFailed(true);
    // The decoded audio went to the failed worker: the light separation decodes its own copy.
    decoded = undefined;
    return light('As 6 faixas não rodaram nesta placa de vídeo: separado em 4 faixas (modo leve).');
  }
};

/** Keep bass/inversions and unclassified harmony; decode one compressed track at a time. */
export const decodeHarmonicAudio = async (stems: StemsRecord) => {
  const tracks = stems.tracks.filter((track) => ['bass', 'guitar', 'piano', 'other'].includes(track.name));
  if (tracks.length !== 4) throw new Error('As faixas harmônicas estão incompletas.');
  let mix = new Float32Array(0);
  for (const track of tracks) {
    const decoded = await decodeForAnalysis(track.blob);
    const mono = downmixMean(decoded.channels);
    if (mono.length > mix.length) { const larger = new Float32Array(mono.length); larger.set(mix); mix = larger; }
    for (let i = 0; i < mono.length; i++) mix[i] = mix[i]! + mono[i]!;
  }
  let peak = 0;
  for (const value of mix) peak = Math.max(peak, Math.abs(value));
  if (peak > 1) for (let i = 0; i < mix.length; i++) mix[i] = mix[i]! / peak;
  return { channels: [mix], sampleRate: 22050, durationSec: mix.length / 22050 };
};
