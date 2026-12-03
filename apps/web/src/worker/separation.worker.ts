/// <reference lib="webworker" />
import {
  DEMUCS,
  MODELS,
  type ModelId,
  SEPARATION_GEOMETRY as G,
  type StemMode,
  applyMasks,
  createStemAccumulator,
  createStreamingAccumulator,
  demucsTrackNames,
  demucsTracks,
  deriveStems,
  istftChunk,
  limitPeak,
  planChunks,
  sliceChunk,
  stftChunk,
} from '@will-music/engine';
import * as ort from 'onnxruntime-web/webgpu';
import { createAlignedMp3 } from '../lib/mp3.ts';
import { ensureModel, fetchModel } from '../lib/models.ts';
import type { SeparationRequest, SeparationResponse, SeparationTracks } from './separationProtocol.ts';

ort.env.logLevel = 'error';
const post = (message: SeparationResponse, transfer: Transferable[] = []) => (self as DedicatedWorkerGlobalScope).postMessage(message, transfer);

// The kara2 graph needs 9 storage buffers per shader stage (WebGPU's default is 8): ask the adapter for its
// real limits, as Musetric does (packages/ai/src/runtime/webgpuDevice.ts, MIT).
const REQUIRED_STORAGE_BUFFERS = 9;
const LIMITS = [
  'maxBufferSize',
  'maxComputeInvocationsPerWorkgroup',
  'maxComputeWorkgroupSizeX',
  'maxComputeWorkgroupSizeY',
  'maxComputeWorkgroupSizeZ',
  'maxComputeWorkgroupStorageSize',
  'maxComputeWorkgroupsPerDimension',
  'maxStorageBufferBindingSize',
  'maxStorageBuffersPerShaderStage',
  'maxUniformBufferBindingSize',
] as const;
const FEATURES: GPUFeatureName[] = ['float32-blendable', 'float32-filterable', 'shader-f16', 'subgroups', 'timestamp-query'];

const createDevice = async (needsKara2: boolean): Promise<GPUDevice> => {
  // Some laptops give no high-performance adapter but do give the default one.
  const adapter = (await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' })) ?? (await navigator.gpu?.requestAdapter());
  if (!adapter) throw new Error('O Chrome não liberou a placa de vídeo (WebGPU) agora. Recarregue a página; se continuar, feche e abra o navegador e confira se a aceleração por hardware está ligada nas configurações. Navegadores sem WebGPU (como o Safari antigo) não separam faixas.');
  if (needsKara2 && adapter.limits.maxStorageBuffersPerShaderStage < REQUIRED_STORAGE_BUFFERS) {
    throw new Error('A placa de vídeo deste aparelho não suporta a separação de voz. Tente a separação em 4 ou 6 faixas.');
  }
  const requiredLimits: Record<string, number> = {};
  for (const limit of LIMITS) requiredLimits[limit] = adapter.limits[limit];
  const device = await adapter.requestDevice({ requiredFeatures: FEATURES.filter((f) => adapter.features.has(f)), requiredLimits });
  // Out of video memory or a driver reset: say so instead of hanging or failing with an engine error.
  void device.lost.then((info) => {
    if (info.reason !== 'destroyed') post({ type: 'error', message: `A placa de vídeo parou no meio da separação (${info.message || 'dispositivo perdido'}). Feche outras abas pesadas, recarregue a página e tente de novo.` });
  });
  return device;
};

// Musetric normalizes the mix to a 0.9 peak before kara2 (the model card validates at that level).
const normalizePeak = (planar: Float32Array, max = 0.9): void => {
  let peak = 0;
  for (const v of planar) peak = Math.max(peak, Math.abs(v));
  if (peak <= max) return;
  const scale = max / peak;
  for (let i = 0; i < planar.length; i++) planar[i] = planar[i]! * scale;
};

/** Incremental MP3 (192 kbps CBR, stereo), aligned with the input (encoder delay cancelled). */
const mp3Stream = async (sampleRate: number) => {
  const enc = await createAlignedMp3(sampleRate, 192);
  return {
    push: (planar: Float32Array, length: number) => enc.push(planar.subarray(0, length), planar.subarray(length, 2 * length)),
    finish: () => enc.finish(),
  };
};

const webgpu = (device: GPUDevice) => [{ name: 'webgpu', device, storageBufferCacheMode: 'simple' } as ort.InferenceSession.WebGpuExecutionProviderOption];

self.onmessage = async (event: MessageEvent<SeparationRequest>) => {
  if (event.data.type !== 'separate') return;
  const { planar, samples, mode } = event.data;
  const needsDemucs = mode !== 'vocals';
  const needsKara2 = mode === 'vocals' || mode === 'full';
  // What the worker is doing, so an error report names the step (and the browser's own error text).
  let stage = 'preparar a placa de vídeo (WebGPU)';
  try {
    const device = await createDevice(needsKara2);
    const ids = [...(needsDemucs ? (['demucs6s'] as const) : []), ...(needsKara2 ? (['kara2Core', 'kara2Data'] as const) : [])];
    const totalBytes = ids.reduce((n, id) => n + MODELS[id].bytes, 0);
    let base = 0;
    // Bytes kept only for a model the cache refused to store, so it is not downloaded a second time.
    const kept = new Map<ModelId, Uint8Array>();
    const load = async (id: (typeof ids)[number]) => {
      stage = `baixar o modelo ${MODELS[id].file}`;
      const bytes = await ensureModel(id, (loaded) => post({ type: 'progress', stage: 'models', done: base + loaded, total: totalBytes }));
      if (bytes) kept.set(id, bytes);
      base += MODELS[id].bytes;
    };
    // Each model is read back (from the cache, or the kept copy) only when its turn comes.
    const take = async (id: ModelId): Promise<Uint8Array> => {
      const bytes = kept.get(id);
      kept.delete(id);
      return bytes ?? fetchModel(id);
    };
    const demucsPlan = needsDemucs ? planChunks(samples, DEMUCS.SEGMENT, DEMUCS.OVERLAP) : [];
    const karaPlan = needsKara2 ? planChunks(samples) : [];
    const totalChunks = demucsPlan.length + karaPlan.length;
    let doneChunks = 0;
    const tick = () => post({ type: 'progress', stage: 'separate', done: ++doneChunks, total: totalChunks });
    const tracks: SeparationTracks = {};
    // Every model is downloaded and verified before any work starts (so a failed download never throws away
    // minutes of separation), but each one is read back from the cache only when its turn comes, so the
    // "full" mode never holds both models (~525 MB) at once.
    for (const id of ids) await load(id);
    // Block 0: the models are ready and the first one is going to the graphics card (it takes a few seconds).
    post({ type: 'progress', stage: 'separate', done: 0, total: totalChunks });

    try {
      // Demucs first: it reads the mix without changing it (kara2 turns the mix buffer into the instrumental).
      if (needsDemucs) {
        const demucsMode = mode as Exclude<StemMode, 'vocals'>;
        // Already optimized offline; re-optimizing it in the browser only spikes memory.
        stage = 'carregar o modelo de 4/6 faixas na placa de vídeo';
        let model: Uint8Array | null = await take('demucs6s');
        const session = await ort.InferenceSession.create(model, { executionProviders: webgpu(device), graphOptimizationLevel: 'disabled' });
        model = null;
        // The block running ahead on the GPU: the session is released only after it settles.
        let ahead: Promise<ort.InferenceSession.OnnxValueMapType> | null = null;
        try {
          const names = demucsTrackNames(demucsMode);
          const encoders = await Promise.all(names.map(() => mp3Stream(DEMUCS.SAMPLE_RATE)));
          const acc = createStreamingAccumulator(demucsPlan, samples, names.length);
          const runBlock = (i: number) => session.run({ [DEMUCS.INPUT]: new ort.Tensor('float32', sliceChunk(planar, samples, demucsPlan[i]!.start, DEMUCS.SEGMENT), [1, 2, DEMUCS.SEGMENT]) });
          // One block ahead: the next block is handed to the GPU before this one is mixed in and encoded to MP3,
          // so the graphics card does not sit idle while the processor encodes.
          ahead = demucsPlan.length ? runBlock(0) : null;
          for (let i = 0; i < demucsPlan.length; i++) {
            stage = `separar em faixas (bloco ${i + 1} de ${demucsPlan.length})`;
            const out = await ahead!;
            ahead = i + 1 < demucsPlan.length ? runBlock(i + 1) : null;
            // A failed block ahead is reported when its turn comes, not as an unhandled rejection now.
            ahead?.catch(() => undefined);
            const stems = out[DEMUCS.OUTPUT]?.data;
            if (!(stems instanceof Float32Array)) throw new Error('O modelo de separação não devolveu as faixas.');
            const region = acc.add(i, demucsTracks(demucsMode, stems, DEMUCS.SEGMENT));
            out[DEMUCS.OUTPUT]?.dispose?.();
            region.stems.forEach((s, k) => {
              // Streaming leaves no room for a whole-song limiter: clamp so LAME never wraps around.
              for (let j = 0; j < s.length; j++) s[j] = Math.max(-0.999, Math.min(0.999, s[j]!));
              encoders[k]!.push(s, region.to - region.from);
            });
            tick();
          }
          names.forEach((name, k) => (tracks[name] = encoders[k]!.finish()));
        } finally {
          await ahead?.catch(() => undefined);
          await session.release();
        }
      }

      if (needsKara2) {
        stage = 'carregar o modelo de voz na placa de vídeo';
        let core: Uint8Array | null = await take('kara2Core');
        let data: Uint8Array | null = await take('kara2Data');
        const session = await ort.InferenceSession.create(core, { executionProviders: webgpu(device), externalData: [{ path: MODELS.kara2Data.file, data }] });
        // The runtime keeps its own copy: release ours (~240 MB) before the chunk loop.
        core = null;
        data = null;
        try {
          normalizePeak(planar);
          const acc = createStemAccumulator(samples, 2);
          for (let i = 0; i < karaPlan.length; i++) {
            stage = `separar a voz (bloco ${i + 1} de ${karaPlan.length})`;
            const stft = stftChunk(sliceChunk(planar, samples, karaPlan[i]!.start, G.chunkSamples));
            const out = await session.run({ stft_repr: new ort.Tensor('float32', stft, [1, 2050, G.frames, 2]) });
            const masks = out.masks?.data;
            if (!(masks instanceof Float32Array)) throw new Error('O modelo de separação não devolveu as máscaras.');
            // Mask 1 = vocals over the mix; mask 2 = backing over the vocals (chained).
            acc.add(i, karaPlan, [istftChunk(applyMasks(stft, masks, 1)), istftChunk(applyMasks(stft, masks, 2))]);
            out.masks?.dispose?.();
            tick();
          }
          const [vocals, backing] = acc.finish();
          const stems = deriveStems(planar, vocals!, backing!);
          limitPeak([stems.instrumental, stems.lead, stems.backing], 0.99);
          const wanted = mode === 'full' ? (['lead', 'backing'] as const) : (['instrumental', 'lead', 'backing'] as const);
          stage = 'gerar os arquivos MP3';
          for (const name of wanted) {
            const enc = await mp3Stream(G.sampleRate);
            enc.push(stems[name], samples);
            tracks[name] = enc.finish();
          }
        } finally {
          await session.release();
        }
      }
      post({ type: 'result', tracks }, Object.values(tracks));
    } finally {
      device.destroy();
    }
  } catch (error) {
    const text = error instanceof Error ? (error.name && error.name !== 'Error' ? `${error.name}: ${error.message}` : error.message) : String(error);
    post({ type: 'error', message: `${stage}: ${text}` });
  }
};
