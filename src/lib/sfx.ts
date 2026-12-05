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

/** One shaped tone: a sine gain envelope over a fixed lifetime. */
function tone(
  ctx: AudioContext,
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
  // Dragging fires dozens of events; one cue per gesture is plenty.
  const now = ctx.currentTime;
  if (now - lastCueAt < 0.04) return;
  lastCueAt = now;
  switch (cue) {
    case "complete":
      // Two rising notes: the classic "done" interval.
      tone(ctx, 660, now, 0.11, 0.05);
      tone(ctx, 990, now + 0.07, 0.16, 0.045);
      break;
    case "uncomplete":
      tone(ctx, 520, now, 0.1, 0.035);
      break;
    case "delete":
      // A short downward sweep, felt more than heard.
      tone(ctx, 300, now, 0.13, 0.04, "triangle");
      break;
    case "reorder":
      tone(ctx, 440, now, 0.05, 0.025);
      break;
    case "add":
      tone(ctx, 780, now, 0.06, 0.03);
      break;
  }
}
