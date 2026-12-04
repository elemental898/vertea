/** Local calendar date helpers. Day-list ids are `YYYYMMDD` strings. */

export function formatId(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}${month}${day}`;
}

export function todayId(): string {
  return formatId(new Date());
}

export function parseId(id: string): Date {
  return new Date(Number(id.slice(0, 4)), Number(id.slice(4, 6)) - 1, Number(id.slice(6, 8)));
}

export function isDayList(id: string): boolean {
  return /^\d{8}$/.test(id);
}

export function addDays(id: string, days: number): string {
  const date = parseId(id);
  date.setDate(date.getDate() + days);
  return formatId(date);
}

export function isBeforeToday(id: string): boolean {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const date = parseId(id);
  date.setHours(0, 0, 0, 0);
  return date.getTime() < today.getTime();
}

export function weekdayName(id: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { weekday: "long" }).format(parseId(id));
}

export function longDate(id: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "long",
    day: "numeric"
  }).format(parseId(id));
}

export function shortDate(id: string, locale: string, options: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" }): string {
  return new Intl.DateTimeFormat(locale, options).format(parseId(id));
}

/** Convert `HH:mm` into the locale's local time string. */
export function formatTime(time: string | null, locale = "en"): string {
  if (!time) return "";
  const [hours, minutes] = time.split(":").map(Number);
  const date = new Date();
  date.setHours(hours, minutes, 0, 0);
  return new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" }).format(date);
}

/** Milliseconds until the next local midnight. */
export function msUntilTomorrow(): number {
  const now = new Date();
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return tomorrow.getTime() - now.getTime();
}

export function dateToInputValue(id: string): string {
  return `${id.slice(0, 4)}-${id.slice(4, 6)}-${id.slice(6, 8)}`;
}

export function inputValueToId(value: string): string {
  return value.replaceAll("-", "");
}
