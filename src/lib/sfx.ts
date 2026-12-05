/**
 * Synthesis of interface cues ("earcons").
 *
 * The design follows the earcon research from Glasgow's Multimodal Interaction
 * Group (Brewster, Wright & Edwards), which is the canonical source for
 * non-verbal interface audio:
 *
 * - "Simple tones such as sine waves or square waves are not effective"; use
 *   harmonic-rich instrument timbres, because harmonics aid perception and
 *   resist masking. Cues here are additive, five harmonics, with the upper
 *   partials decaying faster — what a struck bar physically does.
 * - Differentiate a family by rhythm first, then register and timbre. Similar
 *   rhythms are confused even when spectra differ widely, so each cue below has
 *   its own note count and spacing.
 * - Accent the first note and lengthen the last, so a multi-note cue reads as
 *   one rhythmic unit instead of a sequence of blips.
 * - Keep intensities in a *narrow* band. Intensity is "the main cause of
 *   annoyance"; attention should come from rhythm and pitch. The whole set
 *   spans 6 dB.
 * - Notes under 82.5 ms go unnoticed unless the cue has only one or two notes,
 *   so short notes appear only in the single-note cues.
 * - Pitches stay between 125 Hz and 5 kHz to avoid masking and reach listeners
 *   with age-related high-frequency loss.
 *
 * No audio files: the bundle stays at zero bytes for this feature, and one
 * shared AudioContext serves every cue.
 */
export type Cue = "complete" | "uncomplete" | "delete" | "reorder" | "add";

/**
 * One struck note. `partials` is how many harmonics to stack: fewer reads as
 * softer and woodier, more reads as brighter and more metallic.
 */
export interface Note {
  freq: number;
  at: number;
  dur: number;
  gain: number;
  partials: number;
}

/**
 * Partial amplitudes, summing to 1 so one note's attack peak equals its gain and
 * the measured level is predictable. Roughly a marimba/bell spectrum: strong
 * fundamental, quickly thinning upper partials.
 */
const PARTIAL_AMPS = [0.52, 0.23, 0.12, 0.08, 0.05];

export const CUES: Record<Cue, Note[]> = {
  // Rising fourth, two notes, first accented and the second held longer. The
  // loudest cue in the set because it is the one moment worth celebrating.
  complete: [
    { freq: 659.25, at: 0, dur: 0.1, gain: 0.54, partials: 5 },
    { freq: 987.77, at: 0.085, dur: 0.17, gain: 0.45, partials: 5 }
  ],
  // Three quick descending steps: a falling cascade is rhythmically distinct
  // from the two-note delete below, which descends slowly instead.
  uncomplete: [
    { freq: 587.33, at: 0, dur: 0.085, gain: 0.3, partials: 4 },
    { freq: 493.88, at: 0.08, dur: 0.085, gain: 0.24, partials: 4 },
    { freq: 392, at: 0.16, dur: 0.12, gain: 0.21, partials: 4 }
  ],
  // Four low, wooden, evenly descending steps: removal is final, so it falls
  // away in a staircase. Slow and low, the inverse of the bright rising add.
  delete: [
    { freq: 440, at: 0, dur: 0.1, gain: 0.378, partials: 3 },
    { freq: 349.23, at: 0.1, dur: 0.1, gain: 0.31, partials: 3 },
    { freq: 293.66, at: 0.2, dur: 0.1, gain: 0.26, partials: 3 },
    { freq: 220, at: 0.3, dur: 0.17, gain: 0.22, partials: 3 }
  ],
  // Five rising blips, the brightest and longest cue in the family. Rising motion conveys
  // "something was created"; the high register keeps it clear of the low
  // delete and reorder cues even when they overlap.
  add: [
    { freq: 1046.5, at: 0, dur: 0.085, gain: 0.338, partials: 5 },
    { freq: 1174.66, at: 0.085, dur: 0.085, gain: 0.29, partials: 5 },
    { freq: 1318.5, at: 0.17, dur: 0.085, gain: 0.25, partials: 5 },
    { freq: 1567.98, at: 0.255, dur: 0.085, gain: 0.21, partials: 5 },
    { freq: 2093, at: 0.34, dur: 0.1, gain: 0.17, partials: 5 }
  ],
  // Ambient by design: one soft, low note with a gentle onset. A drag landing
  // happens constantly, so it must confirm without asking for attention. It
  // still fires on every single drop.
  reorder: [{ freq: 392, at: 0, dur: 0.06, gain: 0.314, partials: 3 }]
};

let context: AudioContext | null = null;

function audio(): AudioContext | null {
  if (typeof window === "undefined" || !("AudioContext" in window)) return null;
  context ??= new AudioContext();
  return context;
}

/** One shaped note: stacked harmonics under a fast attack and natural decay. */
function strike(ctx: BaseAudioContext, note: Note, start: number, soft = false): void {
  const count = Math.min(note.partials, PARTIAL_AMPS.length);
  // A softer onset suits ambience; an instant onset reads as a discrete event.
  const attack = soft ? 0.012 : 0.005;
  for (let index = 0; index < count; index++) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(note.freq * (index + 1), start);
    // Upper partials die first, which is what makes a struck bar sound struck
    // rather than like a static chord.
    const partialDur = note.dur / (1 + index * 0.55);
    const level = note.gain * PARTIAL_AMPS[index];
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(level, start + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + partialDur);
    osc.connect(gain).connect(ctx.destination);
    osc.start(start);
    osc.stop(start + partialDur + 0.02);
  }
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
  unlock(ctx, () => {
    const now = ctx.currentTime + 0.005;
    const soft = cue === "reorder";
    for (const note of CUES[cue]) strike(ctx, note, now + note.at, soft);
  });
}

/**
 * Render a cue offline and report what a listener actually receives.
 *
 * Exported for tests: peak and RMS amplitude plus both in dBFS, the unit
 * loudness guidelines and audio tooling are written in.
 */
export async function measureCue(
  cue: Cue,
  sampleRate = 44100
): Promise<{ peak: number; rms: number; peakDb: number; rmsDb: number }> {
  const longest = Math.max(...CUES[cue].map((note) => note.at + note.dur)) + 0.1;
  const offline = new OfflineAudioContext(1, Math.ceil(sampleRate * longest), sampleRate);
  for (const note of CUES[cue]) strike(offline, note, note.at, cue === "reorder");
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
