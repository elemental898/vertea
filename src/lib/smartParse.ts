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
  fifteen: 15,
  twenty: 20,
  thirty: 30,
  forty: 40,
  "forty-five": 45,
  sixty: 60,
  ninety: 90
};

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

/** Words that turn "9h" into a clock time rather than a length. */
const CLOCK_PREPOSITIONS: Record<string, true> = {
  at: true,
  around: true,
  by: true,
  from: true,
  until: true,
  till: true,
  after: true,
  before: true
};

/**
 * One duration atom: a number (digits or a word) followed by its unit.
 * `\s*` between them is what makes "1h30m" and "1 h 30 m" both parse, and the
 * match always indexes into the original text so slicing stays correct. The
 * unit ends on a non-letter, not a word boundary: "1h30m" has no boundary
 * between the unit and the next digit.
 */
const ATOM_RE = new RegExp(
  String.raw`(?:(\d+(?:[.,]\d+)?)|(a|an|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty|forty-five|forty|sixty|ninety))\s*(m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days|w|week|weeks)(?![a-z])`,
  "gi"
);

/** "for" / "in" connecting a title to its duration, at the tail. */
const TRAILING_CONNECTOR = /(?:^|\s)(?:for|in)\s*$/i;

export interface ParsedTask {
  /** The task title with the duration phrase removed. */
  text: string;
  /** Minutes, or null when nothing was recognised. */
  duration: number | null;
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

  const atoms = Array.from(text.matchAll(ATOM_RE), (match) => ({
    start: match.index ?? 0,
    end: (match.index ?? 0) + match[0].length,
    minutes: Math.round(
      (match[1] ? Number(match[1].replace(",", ".")) : (NUMBER_WORDS[match[2].toLowerCase()] ?? 0)) *
        (UNIT_MINUTES[match[3].toLowerCase()] ?? 0)
    )
  }));
  const last = atoms.at(-1);
  // The duration must finish the line (a trailing period is fine).
  if (!last || text.slice(last.end).replace(/\.\s*$/, "").trim() !== "") {
    return { text: original, duration: null };
  }

  // Collect every atom that sits immediately before the last one, separated
  // only by whitespace: "1h 30m" and "2 hours 30 minutes" count as one length.
  let first = atoms.length - 1;
  while (first > 0 && text.slice(atoms[first - 1].end, atoms[first].start).trim() === "") {
    first -= 1;
  }
  const head = atoms[first];
  const before = text.slice(0, head.start);
  const precedingWord = before.trim().split(/\s+/).at(-1)?.toLowerCase() ?? "";
  if (CLOCK_PREPOSITIONS[precedingWord]) {
    return { text: original, duration: null };
  }

  const title = before.replace(TRAILING_CONNECTOR, "").replace(/[\s,;:-]+$/, "").trim();
  const duration = atoms.slice(first).reduce((total, atom) => total + atom.minutes, 0);
  if (!title || duration <= 0) return { text: original, duration: null };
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
