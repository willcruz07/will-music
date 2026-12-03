/// <reference lib="webworker" />
// A helper of the light separation on the processor: its own one-thread model session, one chunk at a time.
import type { InferenceSession } from 'onnxruntime-web/webgpu';
import { createScnetSession, runScnetChunk } from './scnetChunk.ts';

export type ChunkRequest = { type: 'init'; model: Uint8Array } | { type: 'chunk'; index: number; chunk: Float32Array };
export type ChunkResponse = { type: 'ready' } | { type: 'done'; index: number; tracks: Float32Array[] } | { type: 'error'; message: string };

const post = (message: ChunkResponse, transfer: Transferable[] = []) => (self as DedicatedWorkerGlobalScope).postMessage(message, transfer);
let session: InferenceSession | null = null;

self.onmessage = async (event: MessageEvent<ChunkRequest>) => {
  try {
    if (event.data.type === 'init') {
      session = await createScnetSession(event.data.model, 'wasm');
      post({ type: 'ready' });
      return;
    }
    if (!session) throw new Error('O modelo ainda não foi carregado.');
    const tracks = await runScnetChunk(session, event.data.chunk);
    post({ type: 'done', index: event.data.index, tracks }, tracks.map((t) => t.buffer));
  } catch (error) {
    post({ type: 'error', message: error instanceof Error ? error.message : String(error) });
  }
};
