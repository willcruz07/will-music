import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, type StemsRecord } from '../src/lib/db.ts';
import { decodeForAnalysis } from '../src/lib/decode.ts';
import { decodeHarmonicAudio, prepareAnalysisStems } from '../src/lib/analysisAudio.ts';
import { getSessionStems, retainSessionStems, setSessionStems } from '../src/lib/sessionStems.ts';
import { separateSong } from '../src/lib/stems.ts';

vi.mock('../src/lib/decode.ts', () => ({ decodeForAnalysis: vi.fn() }));
vi.mock('../src/lib/stems.ts', async (original) => ({ ...(await original<typeof import('../src/lib/stems.ts')>()), separateSong: vi.fn() }));
const record = (): StemsRecord => ({ songId: 'audio', mode: 'six', model: 'test', sampleRate: 44100,
  tracks: ['vocals', 'drums', 'bass', 'guitar', 'piano', 'other'].map((name) => ({ name: name as StemsRecord['tracks'][number]['name'], blob: new Blob([name]) })), createdAt: '', selectedAt: '' });
beforeEach(async () => { vi.clearAllMocks(); localStorage.clear(); await db.stemSets.clear(); });
afterEach(() => vi.unstubAllGlobals());

describe('analysis audio sources', () => {
  it('mixes only bass, guitar, piano and other, keeping their shared time axis', async () => {
    const stems = record();
    vi.mocked(decodeForAnalysis).mockResolvedValue({ channels: [new Float32Array([0, 0.1, 0])], sampleRate: 22050, durationSec: 3 / 22050 });
    const mix = await decodeHarmonicAudio(stems);
    expect(vi.mocked(decodeForAnalysis).mock.calls.map(([blob]) => stems.tracks.find((track) => track.blob === blob)!.name)).toEqual(['bass', 'guitar', 'piano', 'other']);
    expect(mix.channels[0]![0]).toBe(0);
    expect(mix.channels[0]![1]).toBeCloseTo(0.4);
    expect(mix.channels[0]![2]).toBe(0);
  });

  it('reuses session tracks without separating again', async () => {
    const release = retainSessionStems('audio');
    try {
      const stems = record();
      setSessionStems('audio', stems);
      expect((await prepareAnalysisStems('audio', () => {})).stems).toBe(stems);
      expect(separateSong).not.toHaveBeenCalled();
    } finally { release(); }
  });

  it('separates the light 4 tracks where there is no WebGPU', async () => {
    vi.stubGlobal('navigator', { userAgent: 'test' });
    const release = retainSessionStems('audio');
    try {
      const stems = { ...record(), mode: 'four' as const };
      vi.mocked(separateSong).mockResolvedValueOnce({ record: stems, persisted: false });
      const prepared = await prepareAnalysisStems('audio', () => {});
      expect(prepared.stems).toBe(stems);
      expect(prepared.notice).toContain('4 faixas');
      expect(separateSong).toHaveBeenCalledWith('audio', expect.any(Function), { mode: 'four', persist: false });
    } finally { release(); }
  });

  it('falls back to the light 4 tracks when the 6 tracks fail on the GPU', async () => {
    vi.stubGlobal('navigator', { userAgent: 'test', gpu: { requestAdapter: async () => ({}) } });
    const release = retainSessionStems('audio');
    try {
      const stems = { ...record(), mode: 'four' as const };
      vi.mocked(separateSong).mockRejectedValueOnce(new Error('device lost')).mockResolvedValueOnce({ record: stems, persisted: false });
      const decoded = { planar: new Float32Array(4), samples: 2 };
      expect((await prepareAnalysisStems('audio', () => {}, undefined, decoded)).stems).toBe(stems);
      expect(vi.mocked(separateSong).mock.calls.map((call) => call[2]?.mode)).toEqual(['six', 'four']);
      // The failed worker took the decoded audio: the light run decodes its own copy.
      expect(vi.mocked(separateSong).mock.calls[1]![2]).not.toHaveProperty('decode');
    } finally { release(); }
  });

  it('remembers the failure, so the next song goes straight to the light 4 tracks', async () => {
    vi.stubGlobal('navigator', { userAgent: 'test', gpu: { requestAdapter: async () => ({}) } });
    const stems = { ...record(), mode: 'four' as const };
    vi.mocked(separateSong).mockRejectedValueOnce(new Error('device lost')).mockResolvedValue({ record: stems, persisted: false });
    let release = retainSessionStems('audio');
    try { await prepareAnalysisStems('audio', () => {}); } finally { release(); }
    vi.mocked(separateSong).mockClear();
    release = retainSessionStems('next');
    try {
      expect((await prepareAnalysisStems('next', () => {})).notice).toContain('não rodam neste aparelho');
      expect(vi.mocked(separateSong).mock.calls.map((call) => call[2]?.mode)).toEqual(['four']);
    } finally { release(); }
  });

  it('publishes newly separated tracks without persisting them', async () => {
    vi.stubGlobal('navigator', { userAgent: 'test', gpu: { requestAdapter: async () => ({}) } });
    const release = retainSessionStems('audio');
    try {
      const stems = record();
      vi.mocked(separateSong).mockResolvedValueOnce({ record: stems, persisted: false });
      expect((await prepareAnalysisStems('audio', () => {})).stems).toBe(stems);
      expect(getSessionStems('audio')).toBe(stems);
      expect(separateSong).toHaveBeenCalledWith('audio', expect.any(Function), { mode: 'six', persist: false });
    } finally { release(); }
  });
});
