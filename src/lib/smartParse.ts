/**
 * Smart task parsing.
 *
 * The killer case is a task typed as natural language where a duration is part
 * of the sentence: "Meditate for 15 minutes" is the task "Meditate" plus a
 * 15-minute length. Deliberately narrow, because guessing wrong is worse than
 * not guessing:
 *
 * - Only explicit durations ("15 minutes", "1h", "2 hours 30m", "5h15m").
 * - Only a duration at the END of the line, or after "for" / "in", so a title
 *   like "15 minutes of stretching then coffee" is left alone.
 * - A lone number with no unit is never a duration ("Task 15" stays a title).
 * - A bare hour after a time preposition ("Standup at 9h") is a time of day,
 *   not a length.
 * - The extracted duration must leave a non-empty title.
 */

const NUMBER_WORDS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90
};

/** Tens that may be written as "<tens>-<unit>" or "<tens> <unit>". */
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const UNITS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };

const UNIT_MINUTES: Record<string, number> = {
  m: 1,
  min: 1,
  mins: 1,
  minute: 1,
  minutes: 1,
  h: 60,
  hr: 60,
  hrs: 60,
  hour: 60,
  hours: 60,
  d: 1440,
  day: 1440,
  days: 1440,
  w: 10080,
  week: 10080,
  weeks: 10080
};

const CLOCK_PREPOSITIONS: Record<string, true> = {
  at: true,
  around: true,
  by: true,
  from: true,
  to: true,
  until: true,
  till: true,
  after: true,
  before: true
};

const WORD_ALTERNATION = [...Object.keys(NUMBER_WORDS), "half"].sort((a, b) => b.length - a.length).join("|");
const UNIT_ALTERNATION = Object.keys(UNIT_MINUTES).sort((a, b) => b.length - a.length).join("|");

/**
 * One duration atom: a number followed by its unit.
 *
 * Two boundaries are load-bearing.
 *
 * A digit may sit tight against a unit ("1h30m"), so it takes no leading
 * boundary — but a word number must start a word AND be followed by
 * whitespace. Without that, "and" reads as "an"+d (one day), which made
 * "1 hour and 30 minutes" 1530 minutes, and any word containing "an", "am" or
 * "ad" lost its own letters ("Plan hour", "Team 5h", "bread 5h").
 */
const ATOM_RE = new RegExp(
  String.raw`(?:(\d+(?:[.,]\d+)?)\s*|(?<![a-z])(half\s+an?|${WORD_ALTERNATION})\s+)(${UNIT_ALTERNATION})(?![a-z])`,
  "gi"
);

/** A compound like "twenty five" or "twenty-five" is one number, not 20 + 5. */
const COMPOUND_RE = /(?<![a-z])(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[\s-]+(one|two|three|four|five|six|seven|eight|nine)(?![a-z])/gi;

/** "for" / "in" connecting a title to its duration, at the tail. */
const TRAILING_CONNECTOR = /(?:^|\s)(?:for|in)\s*$/i;

export interface ParsedTask {
  /** The task title with the duration phrase removed. */
  text: string;
  /** Minutes, or null when nothing was recognised. */
  duration: number | null;
}

/** Fold "twenty-five" / "twenty five" into 25 before atoms are scanned. */
function expandCompounds(text: string): string {
  return text.replace(COMPOUND_RE, (_, tens: string, unit: string) => String(TENS[tens.toLowerCase()] + UNITS[unit.toLowerCase()]));
}

/**
 * Squash a number word that runs straight into its unit ("2hours", "5m").
 * Doing it before matching means "Exam" and "Team" are never split into a
 * number word plus the unit hidden inside them.
 */
function foldNumberUnits(text: string): string {
  return text.replace(
    new RegExp(
      String.raw`(?<![a-z])(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?=\s*${UNIT_ALTERNATION})`,
      "gi"
    ),
    (_, word: string) => String(NUMBER_WORDS[word.toLowerCase()])
  );
}

/** Digits, a word number, or "half an" — never a bare unit. */
function numberValue(raw: string): number {
  const lower = raw.toLowerCase();
  if (/^(half\s+an?)$/.test(lower)) return 0.5;
  return NUMBER_WORDS[lower] ?? Number.NaN;
}

/**
 * Pull a trailing duration out of a freshly typed task title.
 *
 *   "Meditate for 15 minutes" → { "Meditate", 15 }
 *   "Study 5h15m"             → { "Study", 315 }
 *   "Call 15 minutes ago"     → unchanged (duration is not at the end)
 */
export function parseDuration(input: string): ParsedTask {
  const original = input;
  const text = input.trim();
  if (!text) return { text: original, duration: null };

  // Work on the expanded copy so match indexes still line up with `text`.
  const expanded = foldNumberUnits(expandCompounds(text));
  const atoms = Array.from(expanded.matchAll(ATOM_RE), (match) => {
    const rawNumber = match[1] ?? match[2];
    const digits = match[1] ? Number(match[1].replace(/,/g, "")) : numberValue(rawNumber);
    return {
      start: match.index ?? 0,
      end: (match.index ?? 0) + match[0].length,
      minutes: Math.round(digits * (UNIT_MINUTES[match[3].toLowerCase()] ?? 0))
    };
  });
  const last = atoms.at(-1);
  // The duration must finish the line (trailing punctuation is fine). Slicing
  // uses `expanded`, since that is the string the match indexes came from.
  if (!last || expanded.slice(last.end).replace(/[\s.,;:!?)\]}"']+$/, "").trim() !== "") {
    return { text: original, duration: null };
  }

  // Collect every atom that sits immediately before the last one, separated
  // only by whitespace or the punctuation people write between lengths
  // ("1h, 30m", "1h - 30m"): those are one length, not two.
  let first = atoms.length - 1;
  while (first > 0 && /^(?:[\s,;:-]*|\s+and\s+)$/.test(expanded.slice(atoms[first - 1].end, atoms[first].start))) {
    first -= 1;
  }
  const head = atoms[first];
  const before = expanded.slice(0, head.start);
  const precedingWord = before.trim().split(/\s+/).at(-1)?.toLowerCase() ?? "";
  if (CLOCK_PREPOSITIONS[precedingWord]) {
    return { text: original, duration: null };
  }
  // A clock range ("9h to 5h", "9h and 10h") is a window, not a length. "and"
  // is deliberately absent: there it joins two parts of one length, as in
  // "1 hour and 30 minutes".
  if (/(?<![a-z])(?:to|until|till|between)\s*$/i.test(before)) {
    return { text: original, duration: null };
  }

  const title = before.replace(TRAILING_CONNECTOR, "").replace(/[\s,;:-]+$/, "").trim();
  const duration = atoms.slice(first).reduce((total, atom) => total + atom.minutes, 0);
  if (!title || !Number.isFinite(duration) || duration <= 0) return { text: original, duration: null };
  return { text: title, duration };
}

/** "15m", "5h", "5h15m" — compact at a glance, echoed by the badge. */
export function formatDuration(minutes: number | null | undefined): string {
  if (!minutes || minutes <= 0) return "";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours}h${rest}m` : `${hours}h`;
}

/**
 * Minutes from a bare duration field: `45` → 45, `1h30` → 90, `1.5h` → 90,
 * `45 minutes` → 45; junk → null.
 *
 * Everything the badge can display (`formatDuration` emits "45m", "1h30m")
 * must round-trip here, so the units mirror its grammar rather than just bare
 * digits. Exponent and hex forms that `Number()` would happily take ("1e2",
 * "0x10") are excluded by the strict shape.
 */
export function parseMinutes(input: string): number | null {
  const raw = input.trim().toLowerCase();
  if (!raw) return null;
  let total = 0;
  let matched = false;
  const atom = /(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours|m|min|mins|minute|minutes|d|day|days)/g;
  for (const match of raw.matchAll(atom)) {
    const value = Number(match[1]);
    const unit = match[2].startsWith("h") ? 60 : match[2].startsWith("d") ? 1440 : 1;
    total += value * unit;
    matched = true;
  }
  if (matched) {
    total = Math.round(total);
    return total > 0 ? total : null;
  }
  // A bare number of minutes: digits only, so "1e2" and "0x10" stay junk.
  if (!/^\d+$/.test(raw)) return null;
  const minutes = Number(raw);
  return minutes > 0 ? minutes : null;
}
