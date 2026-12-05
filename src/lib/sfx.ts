/**
 * Synthesised UI sounds.
 *
 * No audio files and no library: each cue is a couple of oscillators with a
 * fast envelope, which keeps the bundle at zero bytes and lets the whole set
 * share one AudioContext. Created lazily so an app that never makes a sound
 * never allocates one.
 */
export type Cue = "complete" | "uncomplete" | "delete" | "reorder" | "add";

let context: AudioContext | null = null;

function audio(): AudioContext | null {
  if (typeof window === "undefined" || !("AudioContext" in window)) return null;
  context ??= new AudioContext();
  // Browsers may hand back a suspended context until a gesture arrives.
  if (context.state === "suspended") void context.resume();
  return context;
}

/**
 * Scheduling on a suspended context queues the tone at t=0, so every cue made
 * before audio is unlocked would land at once as a single click. Resume first,
 * then schedule on the running clock.
 */
function unlock(ctx: AudioContext, cue: Cue): void {
  if (ctx.state === "running") {
    play(cue, ctx);
    return;
  }
  void ctx
    .resume()
    .then(() => {
      if (ctx.state === "running") play(cue, ctx);
    })
    .catch(() => {});
}

/**
 * Every cue, as data, so the same recipe drives playback and measurement.
 *
 * Gains are chosen to land each cue on a target peak level rather than by ear.
 * System UI sounds sit near −10 dBFS peak (macOS alerts ~−8, Windows ~−10); a
 * short cue needs that much to read as "a sound" on laptop speakers, and less
 * becomes inaudible next to any background audio. The hierarchy is deliberate:
 * completing a task is the loudest, a drag landing is ambient.
 */
export const CUES: Record<Cue, { freq: number; at: number; dur: number; gain: number; type: OscillatorType }[]> = {
  // Rising fifth: unmistakably "done". Target peak −8 dBFS.
  complete: [
    { freq: 660, at: 0, dur: 0.11, gain: 0.4, type: "sine" },
    { freq: 990, at: 0.07, dur: 0.16, gain: 0.36, type: "sine" }
  ],
  // Falling back down, quieter: it undoes a positive event. Target −14 dBFS.
  uncomplete: [{ freq: 520, at: 0, dur: 0.1, gain: 0.203, type: "sine" }],
  // Removal should register without startling. Target −12 dBFS.
  delete: [{ freq: 300, at: 0, dur: 0.13, gain: 0.27, type: "triangle" }],
  // Ambient only: a drag landing happens constantly, so it must sit under the
  // threshold of attention. Quietest cue in the set by design. Target −20 dBFS.
  reorder: [{ freq: 440, at: 0, dur: 0.05, gain: 0.108, type: "sine" }],
  // Target −14 dBFS.
  add: [{ freq: 780, at: 0, dur: 0.06, gain: 0.2, type: "sine" }]
};

/** One shaped tone: a sine gain envelope over a fixed lifetime. */
function tone(
  ctx: BaseAudioContext,
  frequency: number,
  start: number,
  duration: number,
  volume: number,
  type: OscillatorType = "sine"
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(frequency, start);
  // Attack hard, decay exponentially so nothing clicks at the tail.
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(volume, start + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(gain).connect(ctx.destination);
  osc.start(start);
  osc.stop(start + duration + 0.02);
}

let lastCueAt = 0;

/**
 * Play an interface cue.
 *
 * `enabled` is checked by the caller's store so this module never reads config.
 */
export function playCue(cue: Cue, enabled: boolean): void {
  if (!enabled) return;
  const ctx = audio();
  if (!ctx) return;
  unlock(ctx, cue);
}

function play(cue: Cue, ctx: AudioContext): void {
  // Dragging fires dozens of events; one cue per gesture is plenty.
  const now = ctx.currentTime;
  if (now - lastCueAt < 0.04) return;
  lastCueAt = now;
  for (const note of CUES[cue]) {
    tone(ctx, note.freq, now + note.at, note.dur, note.gain, note.type);
  }
}

/**
 * Render a cue offline and report what a listener actually receives.
 *
 * Exported for tests: peak and RMS in linear amplitude, plus the same values in
 * dBFS, which is the unit every loudness guideline is written in.
 */
export async function measureCue(cue: Cue, sampleRate = 44100): Promise<{ peak: number; rms: number; peakDb: number; rmsDb: number }> {
  const length = Math.ceil(sampleRate * 0.5);
  const offline = new OfflineAudioContext(1, length, sampleRate);
  for (const note of CUES[cue]) {
    tone(offline, note.freq, note.at, note.dur, note.gain, note.type);
  }
  const buffer = await offline.startRendering();
  const data = buffer.getChannelData(0);
  let peak = 0;
  let sum = 0;
  for (const sample of data) {
    const abs = Math.abs(sample);
    if (abs > peak) peak = abs;
    sum += sample * sample;
  }
  const rms = Math.sqrt(sum / data.length);
  return {
    peak,
    rms,
    peakDb: 20 * Math.log10(peak || 1e-9),
    rmsDb: 20 * Math.log10(rms || 1e-9)
  };
}
