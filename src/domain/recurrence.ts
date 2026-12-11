/**
 * Recurring tasks: "every N days, weeks, months or years".
 * Pure functions over dates, with no knowledge of storage or the clock.
 */
import {
  addDays,
  daysInMonth,
  makeDate,
  weekStart,
  weekdayOf,
  WEEKDAY_NAMES,
  toUTC,
  type ISODate,
} from './dates';
import type { RepeatRule } from './schema';

/** A safety net so a malformed rule can never spin forever. */
const MAX_STEPS = 50_000;

function* candidates(rule: RepeatRule, start: ISODate): Generator<ISODate> {
  const every = Math.max(1, rule.every);
  if (rule.unit === 'day') {
    for (let k = 0; ; k++) yield addDays(start, k * every);
  }
  if (rule.unit === 'week') {
    const weekdays = rule.weekdays.length
      ? [...new Set(rule.weekdays)].sort((a, b) => a - b)
      : [weekdayOf(start)];
    const firstMonday = weekStart(start);
    for (let k = 0; ; k++) {
      for (const weekday of weekdays) {
        const date = addDays(firstMonday, k * every * 7 + weekday);
        if (date >= start) yield date;
      }
    }
  }
  const [year = 0, month = 1, day = 1] = start.split('-').map(Number);
  const step = rule.unit === 'year' ? every * 12 : every;
  for (let k = 0; ; k++) {
    const index = month - 1 + k * step;
    const y = year + Math.floor(index / 12);
    const m = (index % 12) + 1;
    // A rule that starts on the 31st lands on the last day of shorter months instead of skipping them.
    yield makeDate(y, m, Math.min(day, daysInMonth(y, m)));
  }
}

/** Every occurrence of the rule that falls within `from`..`to`, both inclusive. */
export function occurrencesBetween(rule: RepeatRule, start: ISODate, from: ISODate, to: ISODate): ISODate[] {
  const found: ISODate[] = [];
  let count = 0;
  for (const date of candidates(rule, start)) {
    if (date > to || count >= MAX_STEPS) break;
    if (rule.ends.type === 'on' && date > rule.ends.date) break;
    if (rule.ends.type === 'after' && count >= rule.ends.count) break;
    count++;
    if (date >= from) found.push(date);
  }
  return found;
}

/** The first occurrence strictly after `after`, if the rule has not ended by then. */
export function nextOccurrence(rule: RepeatRule, start: ISODate, after: ISODate): ISODate | null {
  let count = 0;
  for (const date of candidates(rule, start)) {
    if (count >= MAX_STEPS) return null;
    if (rule.ends.type === 'on' && date > rule.ends.date) return null;
    if (rule.ends.type === 'after' && count >= rule.ends.count) return null;
    count++;
    if (date > after) return date;
  }
  return null;
}

/** The first occurrence on or after `date`, if the rule has not ended by then. */
export function firstOccurrenceFrom(rule: RepeatRule, start: ISODate, date: ISODate): ISODate | null {
  return nextOccurrence(rule, start, addDays(date, -1));
}

/**
 * The same rule after its series is moved from one day to another. Only a weekly rule needs changing: the
 * weekday it used to fall on is swapped for the new one. Other rules follow their start day.
 */
export function movedRule(rule: RepeatRule, start: ISODate, from: ISODate, to: ISODate): RepeatRule {
  if (rule.unit !== 'week') return rule;
  const weekdays = rule.weekdays.length ? rule.weekdays : [weekdayOf(start)];
  const moved = weekdays.map((day) => (day === weekdayOf(from) ? weekdayOf(to) : day));
  if (!moved.includes(weekdayOf(to))) moved.push(weekdayOf(to));
  return { ...rule, weekdays: [...new Set(moved)].sort((a, b) => a - b) };
}

const UNIT_LABEL = { day: 'Daily', week: 'Weekly', month: 'Monthly', year: 'Yearly' } as const;

/** A short label for chips: "Weekly", "Every 2 weeks". */
export function shortLabel(rule: RepeatRule): string {
  return rule.every === 1 ? UNIT_LABEL[rule.unit] : `Every ${rule.every} ${rule.unit}s`;
}

function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
}

function listOf(words: string[]): string {
  if (words.length <= 1) return words.join('');
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

/** A full sentence: "Every 2 weeks on Monday and Friday". */
export function describeRule(rule: RepeatRule, start: ISODate): string {
  const every = rule.every === 1 ? `Every ${rule.unit}` : `Every ${rule.every} ${rule.unit}s`;
  let on = '';
  if (rule.unit === 'week') {
    const weekdays = rule.weekdays.length
      ? [...new Set(rule.weekdays)].sort((a, b) => a - b)
      : [weekdayOf(start)];
    on = ` on ${listOf(weekdays.map((d) => WEEKDAY_NAMES[d] ?? ''))}`;
  } else if (rule.unit === 'month') {
    on = ` on the ${ordinal(Number(start.slice(8)))}`;
  } else if (rule.unit === 'year') {
    const month = new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' }).format(toUTC(start));
    on = ` on ${Number(start.slice(8))} ${month}`;
  }
  const ends =
    rule.ends.type === 'on'
      ? `, until ${rule.ends.date}`
      : rule.ends.type === 'after'
        ? `, ${rule.ends.count} times`
        : '';
  return `${every}${on}${ends}`;
}

export const DEFAULT_RULE: RepeatRule = { every: 1, unit: 'week', weekdays: [], ends: { type: 'never' } };
