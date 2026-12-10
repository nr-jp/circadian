/**
 * Calendar-date maths. Dates are plain `YYYY-MM-DD` strings and weeks are ISO 8601 ids (`2026-W50`).
 * All arithmetic is done in UTC so a date never shifts with the device's time zone or daylight saving.
 */

export type ISODate = string;
export type WeekId = string;
/** Monday is 0, Sunday is 6. */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

const DAY_MS = 86_400_000;
const pad = (n: number, width = 2) => String(n).padStart(width, '0');

export const WEEKDAY_NAMES = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

export function isISODate(value: unknown): value is ISODate {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(toUTC(value));
}

export function isWeekId(value: unknown): value is WeekId {
  return typeof value === 'string' && /^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$/.test(value);
}

export function toUTC(date: ISODate): number {
  const [y = NaN, m = NaN, d = NaN] = date.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function fromUTC(time: number): ISODate {
  return new Date(time).toISOString().slice(0, 10);
}

export function makeDate(year: number, month: number, day: number): ISODate {
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

/** Today's date where the person is, not in UTC. */
export function today(now: Date = new Date()): ISODate {
  return makeDate(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

export function addDays(date: ISODate, days: number): ISODate {
  return fromUTC(toUTC(date) + days * DAY_MS);
}

export function diffDays(a: ISODate, b: ISODate): number {
  return Math.round((toUTC(a) - toUTC(b)) / DAY_MS);
}

export function weekdayOf(date: ISODate): Weekday {
  return ((new Date(toUTC(date)).getUTCDay() + 6) % 7) as Weekday;
}

export function weekStart(date: ISODate): ISODate {
  return addDays(date, -weekdayOf(date));
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** ISO week: weeks start on Monday and week 1 is the week containing 4 January. */
export function weekIdOf(date: ISODate): WeekId {
  const monday = weekStart(date);
  const year = Number(addDays(monday, 3).slice(0, 4));
  const firstMonday = weekStart(makeDate(year, 1, 4));
  return `${year}-W${pad(diffDays(monday, firstMonday) / 7 + 1)}`;
}

/** The seven dates of a week, Monday first. */
export function weekDays(week: WeekId): ISODate[] {
  const [year = NaN, number = NaN] = week.split('-W').map(Number);
  const monday = addDays(weekStart(makeDate(year, 1, 4)), (number - 1) * 7);
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

export function shiftWeek(week: WeekId, by: number): WeekId {
  return weekIdOf(addDays(weekDays(week)[0]!, by * 7));
}

export function weekNumber(week: WeekId): number {
  return Number(week.slice(-2));
}

export function monthOf(date: ISODate): string {
  return date.slice(0, 7);
}

const format = (options: Intl.DateTimeFormatOptions) => {
  const formatter = new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' });
  return (date: ISODate) => formatter.format(toUTC(date));
};

export const formatDayMonth = format({ day: 'numeric', month: 'short' }); // 9 Dec
export const formatLong = format({ weekday: 'long', day: 'numeric', month: 'long' }); // Wednesday 9 December
export const formatDate = format({ day: 'numeric', month: 'long', year: 'numeric' }); // 9 December 2026
export const formatShort = format({ weekday: 'short', day: 'numeric', month: 'short' }); // Wed 9 Dec
export const weekdayName = (date: ISODate) => WEEKDAY_NAMES[weekdayOf(date)];

/** "7 to 13 December 2026", or "28 December to 3 January 2027" across a month boundary. */
export function formatWeekRange(week: WeekId): string {
  const days = weekDays(week);
  const first = days[0]!;
  const last = days[6]!;
  const month = format({ month: 'long' });
  const year = last.slice(0, 4);
  const from =
    monthOf(first) === monthOf(last)
      ? String(Number(first.slice(8)))
      : `${Number(first.slice(8))} ${month(first)}`;
  return `${from} to ${Number(last.slice(8))} ${month(last)} ${year}`;
}

/** Local wall-clock time for an instant, e.g. "10:00". */
export function formatTime(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
}

/** "Wed 2 Dec 08:14" in local time. */
export function formatStamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const day = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).format(
    d,
  );
  return `${day} ${formatTime(iso)}`;
}
