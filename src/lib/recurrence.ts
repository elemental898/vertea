import { RRule, rrulestr, type Options } from "rrule";
import type { RepeatingEvent, Task } from "../types";
import { shortDate, weekdayName } from "./date";

export interface RuleDraft {
  repeatingType: string;
  interval: number;
  occurrencesType: string;
  occurrences: number;
  untilDate: string | null;
  daysOfMonth: string;
  weekdays: Record<"mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun", boolean>;
}

export const emptyWeekdays = (): RuleDraft["weekdays"] => ({
  mon: false,
  tue: false,
  wed: false,
  thu: false,
  fri: false,
  sat: false,
  sun: false
});

const weekdayConstants = [RRule.MO, RRule.TU, RRule.WE, RRule.TH, RRule.FR, RRule.SA, RRule.SU];
const weekdayKeys = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;

/** Build an RRule from the editor draft, or null when no recurrence is selected. */
export function buildRule(draft: RuleDraft, listId: string): RRule | null {
  if (!draft.repeatingType) return null;
  const options: Partial<Options> = {
    freq: Number(draft.repeatingType),
    interval: draft.interval || 1,
    dtstart: new Date(Date.UTC(Number(listId.slice(0, 4)), Number(listId.slice(4, 6)) - 1, Number(listId.slice(6, 8))))
  };
  if (draft.repeatingType === "4") {
    options.byweekday = [RRule.MO, RRule.TU, RRule.WE, RRule.TH, RRule.FR];
    options.freq = RRule.WEEKLY;
  }
  if (draft.repeatingType === "5") {
    options.byweekday = weekdayKeys.flatMap((key, index) => (draft.weekdays[key] ? [weekdayConstants[index]] : []));
    options.freq = RRule.WEEKLY;
  }
  if (draft.repeatingType === "6") {
    options.bymonthday = draft.daysOfMonth
      .split(",")
      .map((value) => Number.parseInt(value, 10))
      .filter((value) => Number.isFinite(value));
    options.freq = RRule.MONTHLY;
  }
  if (draft.occurrencesType === "ocurrences") options.count = draft.occurrences;
  if (draft.occurrencesType === "untilDate" && draft.untilDate) options.until = new Date(`${draft.untilDate}T23:59:59`);
  return new RRule(options);
}

export function parseRule(rule: string): RuleDraft {
  const draft: RuleDraft = {
    repeatingType: "",
    interval: 1,
    occurrencesType: "",
    occurrences: 1,
    untilDate: null,
    daysOfMonth: "",
    weekdays: emptyWeekdays()
  };
  const parsed = rrulestr(rule);
  const options = parsed.options;
  draft.repeatingType = String(options.freq);
  draft.interval = options.interval;
  draft.occurrences = options.count ?? 1;
  draft.untilDate = options.until ? options.until.toISOString().slice(0, 10) : null;
  if (options.byweekday) {
    const days = (options.byweekday as unknown as number[]).map((day) => Number(day));
    weekdayKeys.forEach((key, index) => (draft.weekdays[key] = days.includes(index)));
    draft.repeatingType = "5";
  }
  if (options.bymonthday && options.bymonthday.length > 0) {
    draft.repeatingType = "6";
    draft.daysOfMonth = options.bymonthday.join(",");
  }
  return draft;
}

/** Dates (as UTC `YYYYMMDD`, matching the legacy cache) between two instants. */
export function expandRule(rule: string, from: Date, to: Date): string[] {
  try {
    return rrulestr(rule)
      .between(from, to, true)
      .map(
        (date) =>
          `${date.getUTCFullYear()}${String(date.getUTCMonth() + 1).padStart(2, "0")}${String(date.getUTCDate()).padStart(2, "0")}`
      );
  } catch {
    return [];
  }
}

export function describeFrequency(event: RepeatingEvent, translate: (key: string) => string, locale: string): string {
  const start = event.startDate ? new Date(event.startDate) : new Date();
  const startId = `${start.getUTCFullYear()}${String(start.getUTCMonth() + 1).padStart(2, "0")}${String(start.getUTCDate()).padStart(2, "0")}`;
  switch (event.type) {
    case "0":
      return `${translate("todoDetails.yearly")} / ${shortDate(startId, locale)}`;
    case "1":
      return `${translate("todoDetails.monthly")} / ${shortDate(startId, locale, { day: "numeric" })}`;
    case "2":
      return `${translate("todoDetails.weekly")} / ${weekdayName(startId, locale)}`;
    case "3":
      return translate("todoDetails.daily");
    case "4":
      return translate("todoDetails.weekdays");
    case "5":
      return translate("todoDetails.customWeekdays");
    case "6":
      return `${translate("todoDetails.daysOfMonth")} / ${event.repeatingRule.split("BYMONTHDAY=")[1] ?? ""}`;
    default:
      return event.repeatingRule;
  }
}

/** Build the persistable event record from a rule and its template task. */
export function createRepeatingEvent(
  rule: RRule,
  id: string,
  todo: Task,
  draft: RuleDraft
): RepeatingEvent {
  const template: Task = JSON.parse(JSON.stringify(todo));
  template.repeatingEvent = id;
  const event: RepeatingEvent = {
    id,
    startDate: rule.options.dtstart.toISOString(),
    repeatingRule: rule.toString(),
    type: draft.repeatingType,
    ocurrencesType: draft.occurrencesType,
    data: template
  };
  if (draft.occurrencesType === "ocurrences") {
    const all = rule.all();
    event.endDate = all.length ? all[all.length - 1].toISOString() : undefined;
  } else if (draft.occurrencesType === "untilDate" && rule.options.until) {
    event.endDate = rule.options.until.toISOString();
  } else {
    const end = new Date();
    end.setFullYear(end.getFullYear() + 15);
    event.endDate = end.toISOString();
  }
  return event;
}
