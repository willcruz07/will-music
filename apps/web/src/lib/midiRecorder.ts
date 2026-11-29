import type { NoteEvent } from '@will-music/engine';
import { midiToHz } from './synth.ts';

export type MidiAccessState = { status: 'unsupported' | 'asking' | 'denied' | 'ready'; access?: MIDIAccess };

/** Asks the browser for MIDI input (a permission prompt the first time). Safari has no Web MIDI. */
export const requestMidi = async (): Promise<MidiAccessState> => {
  if (typeof navigator.requestMIDIAccess !== 'function') return { status: 'unsupported' };
  try {
    return { status: 'ready', access: await navigator.requestMIDIAccess() };
  } catch {
    return { status: 'denied' };
  }
};

/** `peek` gives the notes so far (held ones end now) while recording; `stop` ends the take and gives them all. */
export type Recording = { peek: () => NoteEvent[]; stop: () => NoteEvent[] };

/**
 * Records one MIDI input over a metronome: one bar of count-in, then every note with its exact time. Note times come
 * back in seconds from the downbeat after the count-in. The clicks are scheduled on the audio clock and mapped to the
 * MIDI clock with the output timestamp, so the speaker's latency does not push the notes off the beat.
 * Call it from a click: the audio context needs a user gesture.
 */
export const startRecording = (options: { input: MIDIInput; bpm: number; beatsPerBar?: number; monitor: boolean; onBeat: (index: number) => void }): Recording => {
  const { input, bpm, monitor, onBeat } = options;
  const beatsPerBar = options.beatsPerBar ?? 4;
  const ctx = new AudioContext();
  void ctx.resume();
  const beat = 60 / bpm;
  const first = ctx.currentTime + 0.2;
  const toPerformance = (t: number) => {
    const stamp = ctx.getOutputTimestamp?.();
    if (stamp?.contextTime && stamp.performanceTime) return stamp.performanceTime + (t - stamp.contextTime) * 1000;
    return performance.now() + (t - ctx.currentTime + (ctx.outputLatency || ctx.baseLatency || 0)) * 1000;
  };

  const click = (at: number, accent: boolean) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = accent ? 1600 : 1000;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.35, at + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.05);
    osc.connect(gain).connect(ctx.destination);
    osc.start(at);
    osc.stop(at + 0.06);
  };
  let next = first;
  let index = 0;
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const schedule = () => {
    while (next < ctx.currentTime + 0.12) {
      click(next, index % beatsPerBar === 0);
      const i = index;
      const timer = setTimeout(() => { timers.delete(timer); onBeat(i); }, Math.max(0, (next - ctx.currentTime) * 1000));
      timers.add(timer);
      index += 1;
      next += beat;
    }
  };
  schedule();
  const ticker = setInterval(schedule, 25);

  const held = new Map<number, { start: number; velocity: number; voice?: { osc: OscillatorNode; gain: GainNode } }>();
  const raw: { pitch: number; start: number; end: number; velocity: number }[] = [];
  const release = (pitch: number, at: number) => {
    const note = held.get(pitch);
    if (!note) return;
    held.delete(pitch);
    raw.push({ pitch, start: note.start, end: at, velocity: note.velocity });
    if (note.voice) {
      note.voice.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.04);
      note.voice.osc.stop(ctx.currentTime + 0.3);
    }
  };
  input.onmidimessage = (e) => {
    const data = e.data;
    if (!data || data.length < 3) return;
    const command = data[0]! & 0xf0;
    const pitch = data[1]!;
    const velocity = data[2]!;
    if (command === 0x90 && velocity > 0) {
      release(pitch, e.timeStamp);
      let voice: { osc: OscillatorNode; gain: GainNode } | undefined;
      if (monitor) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.value = midiToHz(pitch);
        gain.gain.value = 0.08 + 0.17 * (velocity / 127);
        osc.connect(gain).connect(ctx.destination);
        osc.start();
        voice = { osc, gain };
      }
      held.set(pitch, { start: e.timeStamp, velocity: velocity / 127, voice });
    } else if (command === 0x80 || command === 0x90) release(pitch, e.timeStamp);
  };

  // Note times in seconds from the downbeat after the count-in; notes over before it were played during the count-in.
  const collect = (now: number): NoteEvent[] => {
    const origin = toPerformance(first + beatsPerBar * beat);
    const open = [...held].map(([pitch, n]) => ({ pitch, start: n.start, end: now, velocity: n.velocity }));
    return [...raw, ...open]
      .map((n) => ({ pitch: n.pitch, start: (n.start - origin) / 1000, end: (n.end - origin) / 1000, velocity: n.velocity }))
      .filter((n) => n.end > 0)
      .sort((a, b) => a.start - b.start);
  };

  return {
    peek: () => collect(performance.now()),
    stop() {
      clearInterval(ticker);
      timers.forEach(clearTimeout);
      input.onmidimessage = null;
      const now = performance.now();
      [...held.keys()].forEach((pitch) => release(pitch, now));
      const notes = collect(now);
      void ctx.close();
      return notes;
    },
  };
};
