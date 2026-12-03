/// <reference lib="webworker" />
// Light 4-track separation (SCNet Tran Small): on the GPU when the browser gives WebGPU; otherwise on the processor,
// with one helper worker per spare core so several 11 s chunks are separated at once. Chunks are merged in order
// with their overlaps, and each finished stretch is encoded to MP3 right away, so the song is never held as float
// tracks.
import { MODELS, SCNET, createStreamingAccumulator, planChunks, sliceChunk } from '@will-music/engine';
import type { InferenceSession } from 'onnxruntime-web/webgpu';
import { createAlignedMp3 } from '../lib/mp3.ts';
import { ensureModel, fetchModel } from '../lib/models.ts';
import { createScnetSession, runScnetChunk } from './scnetChunk.ts';
import type { ChunkRequest, ChunkResponse } from './separationLiteChunk.worker.ts';
import type { SeparationRequest, SeparationResponse, SeparationTracks } from './separationProtocol.ts';

const post = (message: SeparationResponse, transfer: Transferable[] = []) => (self as DedicatedWorkerGlobalScope).postMessage(message, transfer);
const NAMES = ['vocals', 'drums', 'bass', 'other'] as const;

/** Sessions to run side by side on the processor: up to 4 on a computer (one core left free), 1 on phones (memory). */
const helperCount = (): number => {
  const phone = /android|mobile|iphone|ipad/i.test(navigator.userAgent);
  return phone ? 1 : Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
};

/** Separates every chunk with a pool of helper workers; `take` receives the results strictly in chunk order. */
const runPool = (model: Uint8Array, size: number, count: number, slice: (i: number) => Float32Array, take: (i: number, tracks: Float32Array[]) => void): Promise<void> =>
  new Promise((resolve, reject) => {
    const helpers = Array.from({ length: size }, () => new Worker(new URL('./separationLiteChunk.worker.ts', import.meta.url), { type: 'module' }));
    const finish = (error?: Error) => { helpers.forEach((h) => h.terminate()); if (error) reject(error); else resolve(); };
    const waiting = new Map<number, Float32Array[]>();
    let next = 0;
    let done = 0;
    const send = (helper: Worker) => {
      if (next >= count) return;
      const index = next++;
      const chunk = slice(index);
      helper.postMessage({ type: 'chunk', index, chunk } satisfies ChunkRequest, [chunk.buffer]);
    };
    for (const helper of helpers) {
      helper.onerror = (event) => finish(new Error(event.message || 'Um processo auxiliar da separação parou.'));
      helper.onmessage = (event: MessageEvent<ChunkResponse>) => {
        const msg = event.data;
        if (msg.type === 'error') return finish(new Error(msg.message));
        if (msg.type === 'ready') return send(helper);
        waiting.set(msg.index, msg.tracks);
        // Out-of-order results wait here (at most one per helper) until the chunks before them are merged.
        while (waiting.has(done)) {
          take(done, waiting.get(done)!);
          waiting.delete(done);
          done++;
        }
        if (done === count) finish();
        else send(helper);
      };
      helper.postMessage({ type: 'init', model: model.slice() } satisfies ChunkRequest);
    }
  });

self.onmessage = async (event: MessageEvent<SeparationRequest>) => {
  if (event.data.type !== 'separate') return;
  const { planar, samples } = event.data;
  let stage = `baixar o modelo ${MODELS.scnetTran.file}`;
  let session: InferenceSession | null = null;
  try {
    const kept = await ensureModel('scnetTran', (loaded) => post({ type: 'progress', stage: 'models', done: loaded, total: MODELS.scnetTran.bytes }));
    stage = 'carregar o modelo de 4 faixas (modo leve)';
    const model: Uint8Array = kept ?? (await fetchModel('scnetTran'));
    const plan = planChunks(samples, SCNET.SEGMENT, SCNET.OVERLAP);
    const encoders = await Promise.all(NAMES.map(() => createAlignedMp3(SCNET.SAMPLE_RATE, 192)));
    const acc = createStreamingAccumulator(plan, samples, NAMES.length);
    const slice = (i: number) => sliceChunk(planar, samples, plan[i]!.start, SCNET.SEGMENT);
    const take = (i: number, tracks: Float32Array[]) => {
      const region = acc.add(i, tracks);
      const length = region.to - region.from;
      region.stems.forEach((s, k) => {
        for (let j = 0; j < s.length; j++) s[j] = Math.max(-0.999, Math.min(0.999, s[j]!));
        encoders[k]!.push(s.subarray(0, length), s.subarray(length, 2 * length));
      });
      post({ type: 'progress', stage: 'separate', done: i + 1, total: plan.length });
    };
    post({ type: 'progress', stage: 'separate', done: 0, total: plan.length });

    // The GPU first (much faster); any failure there goes on with the processor from the same chunk.
    const adapter = await (navigator as Navigator & { gpu?: { requestAdapter: () => Promise<unknown> } }).gpu?.requestAdapter().catch(() => null);
    session = adapter ? await createScnetSession(model, 'webgpu').catch(() => null) : null;
    let from = 0;
    stage = 'separar em faixas na placa de vídeo';
    while (session && from < plan.length) {
      try {
        take(from, await runScnetChunk(session, slice(from)));
        from++;
      } catch {
        await session.release().catch(() => undefined);
        session = null;
      }
    }
    if (from < plan.length) {
      const size = Math.min(helperCount(), plan.length - from);
      stage = `separar em faixas no processador (${size} ${size === 1 ? 'núcleo' : 'núcleos'})`;
      if (size > 1) {
        await runPool(model, size, plan.length - from, (i) => slice(from + i), (i, tracks) => take(from + i, tracks));
      } else {
        session = await createScnetSession(model, 'wasm');
        for (let i = from; i < plan.length; i++) take(i, await runScnetChunk(session, slice(i)));
      }
    }
    const result: SeparationTracks = {};
    NAMES.forEach((name, k) => (result[name] = encoders[k]!.finish()));
    post({ type: 'result', tracks: result }, Object.values(result));
  } catch (error) {
    const text = error instanceof Error ? (error.name && error.name !== 'Error' ? `${error.name}: ${error.message}` : error.message) : String(error);
    post({ type: 'error', message: `${stage}: ${text}` });
  } finally {
    await session?.release().catch(() => undefined);
  }
};
