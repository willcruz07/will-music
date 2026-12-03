// One SCNet chunk: planar stereo window in, the four stems out (shared by the light worker and its helpers).
import { SCNET, scnetSpectrum, scnetStems, scnetTracks, SCNET_FRAMES } from '@will-music/engine';
import * as ort from 'onnxruntime-web/webgpu';

ort.env.logLevel = 'error';
// One thread per session: the app is not cross-origin isolated, so WASM has no shared-memory threads; the
// processor's cores are used by running several sessions side by side (separationLiteChunk.worker.ts).
ort.env.wasm.numThreads = 1;

export const createScnetSession = (model: Uint8Array, provider: 'webgpu' | 'wasm') =>
  ort.InferenceSession.create(model, { executionProviders: [provider], graphOptimizationLevel: 'all' });

export const runScnetChunk = async (session: ort.InferenceSession, chunk: Float32Array): Promise<Float32Array[]> => {
  const input = new ort.Tensor('float32', scnetSpectrum(chunk), [1, 4, 2049, SCNET_FRAMES]);
  try {
    const out = await session.run({ [SCNET.INPUT]: input });
    const data = out[SCNET.OUTPUT]?.data;
    if (!(data instanceof Float32Array)) throw new Error('O modelo de separação não devolveu as faixas.');
    const tracks = scnetTracks(scnetStems(data));
    out[SCNET.OUTPUT]?.dispose?.();
    return tracks;
  } finally {
    input.dispose?.();
  }
};
