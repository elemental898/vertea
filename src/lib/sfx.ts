/**
 * Synthesis of interface cues.
 *
 * Two influences, pulled in opposite directions, which is why the design is
 * specific rather than generic:
 *
 * 1. Earcon research (Brewster, Wright & Edwards, Glasgow MIG) says pure sines
 *    are ineffective and that instruments need harmonics to be perceived and to
 *    survive masking. It also says intensity must stay narrow, because loudness
 *    is what makes sounds annoying; salience should come from pitch and rhythm.
 *
 * 2. Elegance. Harmonics are perceptually "brightness", and brightness plus a
 *    short envelope plus a high register is exactly the recipe for a cheap game
 *    jingle. Premium interface sound is the opposite: a low-mid fundamental, a
 *    soft onset of 15-35 ms rather than a transient, two or three gently
 *    decaying partials under a lowpass, a long tail, and a real room around it.
 *
 * So each note is a soft mallet: a fundamental plus two quiet partials, through
 * a lowpass, with an exponential decay measured in hundreds of milliseconds,
 * sent into a shared convolution reverb. Notes overlap rather than arpeggiate,
 * so motion reads as legato.
 *
 * No audio files: the reverb impulse is generated at runtime, so the bundle
 * stays at zero bytes for this feature.
 */
export type Cue = "complete" | "uncomplete" | "delete" | "reorder" | "add" | "timerStart" | "timerPause" | "timerStop" | "timerDone" | "overdue";

export interface Note {
  /** Fundamental in Hz. Kept in the 140-900 range: above that reads as toy. */
  freq: number;
  /** Seconds from the start of the cue. */
  at: number;
  /** Total decay time. Long by design; these are not blips. */
  dur: number;
  /** Peak amplitude of the whole note. */
  gain: number;
  /** Stacked partials. Two or three: enough to sound struck, dark enough to be elegant. */
  partials: number;
  /** Stereo position, -1..1. Small values only; cues should sit centre. */
  pan?: number;
}

/**
 * Partial amplitudes, summing to 1 so a note's attack peak equals its gain and
 * the measured level is predictable. A soft mallet spectrum, not a bell: the
 * second and third partials are present but far below the fundamental, so the
 * timbre is warm rather than metallic.
 */
const PARTIAL_AMPS = [0.78, 0.15, 0.07];

export const CUES: Record<Cue, Note[]> = {
  // A rising fifth in the mid register, the two notes overlapping by a third of
  // their length so the motion glides instead of stepping. The only cue that
  // rises, and the loudest, because completing is the moment worth marking.
  complete: [
    { freq: 392, at: 0, dur: 0.9, gain: 0.3319, partials: 3, pan: -0.14 },
    { freq: 523.25, at: 0.11, dur: 1.0, gain: 0.2299, partials: 2, pan: 0.14 }
  ],
  // The mirror image, quieter and unresolved: a falling semitone that never
  // lands on the tonic. Undoing a completion should not feel rewarded.
  uncomplete: [
    { freq: 293.66, at: 0, dur: 0.55, gain: 0.1652, partials: 2, pan: 0 },
    { freq: 261.63, at: 0.12, dur: 0.8, gain: 0.126, partials: 2, pan: 0 }
  ],
  // Two octaves below complete: two low notes falling a fourth, wide apart and
  // slow. Final, dark, and unmistakably distinct from every higher cue.
  delete: [
    { freq: 174.61, at: 0, dur: 0.7, gain: 0.2287, partials: 3, pan: -0.08 },
    { freq: 130.81, at: 0.16, dur: 0.95, gain: 0.2052, partials: 2, pan: 0.08 }
  ],
  // Ambient by design and the quietest cue: a single soft low note with a long
  // tail. It confirms a drop without asking for attention. There is no rate
  // limit — it plays on every single drop.
  reorder: [{ freq: 220, at: 0, dur: 0.5, gain: 0.1213, partials: 2, pan: 0 }],
  // A single soft note a fourth below complete's tonic: creation is immediate,
  // so it needs no motion, but it stays a mallet rather than a beep.
  add: [{ freq: 349.23, at: 0, dur: 0.7, gain: 0.1714, partials: 2, pan: 0 }],
  // Timer start: two notes falling a fourth, long tails. Two distinct notes in
  // the mid register say "beginning something" and cannot be mistaken for the
  // single add note or complete's rising fifth.
  timerStart: [
    { freq: 466.16, at: 0, dur: 1.1, gain: 0.2, partials: 2, pan: -0.12 },
    { freq: 349.23, at: 0.16, dur: 0.9, gain: 0.16, partials: 2, pan: 0.12 }
  ],
  // Timer pause: one short note a whole tone below the start note. Reading as
  // "slightly less" is what makes the pair legible without thinking.
  timerPause: [{ freq: 415.3, at: 0, dur: 0.35, gain: 0.15, partials: 2, pan: 0 }],
  // Timer stop: three low notes falling stepwise and slow. Stop abandons the
  // session, so it closes downward and keeps the dark register of delete
  // without sharing its shape.
  timerStop: [
    { freq: 220, at: 0, dur: 0.75, gain: 0.16, partials: 2, pan: -0.1 },
    { freq: 174.61, at: 0.15, dur: 0.8, gain: 0.14, partials: 2, pan: 0.1 },
    { freq: 164.81, at: 0.32, dur: 0.9, gain: 0.13, partials: 3, pan: 0 }
  ],
  // Timer done: two notes falling from the high mid register, short then long.
  // A session closing rather than a task completing, so it never borrows
  // complete's rising fifth.
  timerDone: [
    { freq: 523.25, at: 0, dur: 0.45, gain: 0.19, partials: 2, pan: -0.1 },
    { freq: 392, at: 0.13, dur: 0.95, gain: 0.2, partials: 3, pan: 0.1 }
  ],
  // Overdue: three short pulses, a minor second apart and never resolving.
  // Persistent unease without urgency theater; it must survive repeating every
  // few minutes without becoming grating.
  overdue: [
    { freq: 293.66, at: 0, dur: 0.35, gain: 0.14, partials: 2, pan: -0.12 },
    { freq: 311.13, at: 0.4, dur: 0.3, gain: 0.13, partials: 2, pan: 0.12 },
    { freq: 293.66, at: 0.75, dur: 0.3, gain: 0.13, partials: 3, pan: 0 }
  ]
};

let context: AudioContext | null = null;
/** One room per context: nodes cannot be shared across contexts. */
const rooms = new WeakMap<BaseAudioContext, ConvolverNode>();

/** A short exponential-noise impulse: the difference between "dry" and "premium". */
function impulse(ctx: BaseAudioContext, seconds = 1.1, decay = 4.2): AudioBuffer {
  const rate = ctx.sampleRate;
  const buffer = ctx.createBuffer(1, Math.ceil(rate * seconds), rate);
  const data = buffer.getChannelData(0);
  // Seeded so the tail is identical every run and tests can compare it.
  let seed = 0x2f6e2b1;
  for (let index = 0; index < data.length; index++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const noise = (seed / 0xffffffff) * 2 - 1;
    // A short pre-delay keeps the direct sound crisp while the tail blooms.
    const t = index / rate;
    const warmup = t < 0.012 ? t / 0.012 : 1;
    data[index] = noise * Math.pow(1 - index / data.length, decay) * warmup * 0.6;
  }
  return buffer;
}

/** How much of each cue is room rather than direct sound. */
export const WET = 0.26;

/**
 * The shared room. Built once per context and wired to the destination once —
 * connecting it per note would stack sends and turn the mix into mush.
 */
function roomFor(ctx: BaseAudioContext): ConvolverNode {
  const existing = rooms.get(ctx);
  if (existing) return existing;
  const room = ctx.createConvolver();
  room.buffer = impulse(ctx);
  room.normalize = true;
  const wet = ctx.createGain();
  wet.gain.value = WET;
  // A dark tail: broadband noise reverb reads as hiss, not as a room.
  const damp = ctx.createBiquadFilter();
  damp.type = "lowpass";
  damp.frequency.value = 2200;
  damp.Q.value = 0.5;
  room.connect(damp).connect(wet).connect(ctx.destination);
  rooms.set(ctx, room);
  return room;
}

function audio(): AudioContext | null {
  if (typeof window === "undefined" || !("AudioContext" in window)) return null;
  context ??= new AudioContext();
  return context;
}

/** One soft mallet note: dark spectrum, gentle onset, long decay, a little room. */
function strike(ctx: BaseAudioContext, note: Note, start: number, target: AudioNode): void {
  const count = Math.min(note.partials, PARTIAL_AMPS.length);
  // A 25 ms onset is the single biggest difference between "premium" and
  // "childish": the ear reads a fast onset as a click, a slow one as an object.
  const attack = 0.03 + note.dur * 0.04;
  const out = ctx.createGain();
  out.gain.value = 1;
  // Roll the top off the partials so nothing is bright enough to bite.
  const tone = ctx.createBiquadFilter();
  tone.type = "lowpass";
  // Relative to the fundamental, so a high note is not merely quieter but
  // actually darker: nothing above ~2.6 harmonics survives.
  tone.frequency.value = Math.min(note.freq * 2.2, 1800);
  tone.Q.value = 0.6;
  for (let index = 0; index < count; index++) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    // A hair of downward drift: static oscillators read as synthetic, and the
    // drift is what makes a tone feel struck rather than generated.
    osc.frequency.setValueAtTime(note.freq * (index + 1) * 1.004, start);
    osc.frequency.exponentialRampToValueAtTime(note.freq * (index + 1) * 0.998, start + note.dur);
    // Upper partials fade first and faster, so the note darkens as it decays.
    const partialDur = note.dur / (1 + index * 0.75);
    const level = note.gain * PARTIAL_AMPS[index];
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(level, start + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + partialDur);
    osc.connect(gain).connect(tone);
    osc.start(start);
    osc.stop(start + partialDur + 0.03);
  }
  tone.connect(out);
  let tail: AudioNode = out;
  if (note.pan && "createStereoPanner" in ctx) {
    const panner = ctx.createStereoPanner();
    panner.pan.value = note.pan;
    out.connect(panner);
    tail = panner;
  }
  tail.connect(target);
  tail.connect(roomFor(ctx));
}

/**
 * Scheduling on a suspended context queues the note at t=0, so every cue made
 * before audio is unlocked would land at once as one click. Resume first, then
 * schedule on the running clock.
 */
function unlock(ctx: AudioContext, render: () => void): void {
  if (ctx.state === "running") {
    render();
    return;
  }
  void ctx
    .resume()
    .then(() => {
      if (ctx.state === "running") render();
    })
    .catch(() => {});
}

function render(cue: Cue, ctx: BaseAudioContext, start: number, highpass = 0): void {
  const master = ctx.createGain();
  master.gain.value = 1;
  if (highpass) {
    // Measurement path only: isolate the "bite" band above this frequency.
    const filter = ctx.createBiquadFilter();
    filter.type = "highpass";
    filter.frequency.value = highpass;
    filter.Q.value = 0.707;
    master.connect(filter).connect(ctx.destination);
  } else {
    master.connect(ctx.destination);
  }
  for (const note of CUES[cue]) strike(ctx, note, start + note.at, master);
}

/**
 * Play an interface cue.
 *
 * There is deliberately no rate limit: every drop, every tick, every delete is
 * its own event and must be heard. `enabled` is read by the caller's store, so
 * this module never touches config.
 */
export function playCue(cue: Cue, enabled: boolean): void {
  if (!enabled) return;
  const ctx = audio();
  if (!ctx) return;
  unlock(ctx, () => render(cue, ctx, ctx.currentTime + 0.01));
}

/** Frequency above which energy reads as "bite" rather than body. */
export const BITE_HZ = 1200;

/**
 * Render a cue offline and report what a listener actually receives.
 *
 * Exported for tests, in the units loudness guidelines are written in (dBFS)
 * plus two shape metrics that separate elegant from cheap:
 *
 * - `attack`: seconds from onset to half of peak. Under ~10 ms the ear reads a
 *   click; a soft mallet takes 15 ms or more.
 * - `brightness`: share of energy above `BITE_HZ`. This is the metric that
 *   actually separates a soft, dark cue from a buzzy, childish one — a chiptune
 *   beep puts most of its energy up there, a mallet very little.
 */
export async function measureCue(
  cue: Cue,
  sampleRate = 44100
): Promise<{ peak: number; rms: number; peakDb: number; rmsDb: number; attack: number; brightness: number; dur: number }> {
  const notes = CUES[cue];
  const longest = Math.max(...notes.map((note) => note.at + note.dur)) + 0.6;
  const length = Math.ceil(sampleRate * longest);

  const full = new OfflineAudioContext(1, length, sampleRate);
  render(cue, full, 0.01);

  const bite = new OfflineAudioContext(1, length, sampleRate);
  render(cue, bite, 0.01, BITE_HZ);

  const [all, high] = await Promise.all([full.startRendering(), bite.startRendering()]);
  const data = all.getChannelData(0);
  const highData = high.getChannelData(0);

  let peak = 0;
  let sum = 0;
  let sumHigh = 0;
  for (let index = 0; index < data.length; index++) {
    const abs = Math.abs(data[index]);
    if (abs > peak) peak = abs;
    sum += data[index] * data[index];
    sumHigh += highData[index] * highData[index];
  }

  // Onset-to-half-peak, measured from where sound actually begins.
  let attackIndex = 0;
  for (let index = 0; index < data.length; index++) {
    if (Math.abs(data[index]) >= peak / 2) {
      attackIndex = index;
      break;
    }
  }
  const firstSound = data.findIndex((sample) => Math.abs(sample) > 0.0005);
  const attack = Math.max(0, (attackIndex - Math.max(firstSound, 0)) / sampleRate);

  const rms = Math.sqrt(sum / data.length);
  return {
    peak,
    rms,
    peakDb: 20 * Math.log10(peak || 1e-9),
    rmsDb: 20 * Math.log10(rms || 1e-9),
    attack,
    brightness: sum > 0 ? sumHigh / sum : 0,
    dur: longest
  };
}
