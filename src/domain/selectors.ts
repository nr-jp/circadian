/** Read-only questions the screens ask of the data. */
import { addDays, today, weekDays, weekdayOf, type ISODate, type WeekId, type Weekday } from './dates';
import { bucket } from './commands';
import { lineKey } from './dividers';
import { nextOccurrence, shortLabel } from './recurrence';
import type {
  CalendarEvent,
  ClaudeLink,
  Comment,
  Divider,
  Entry,
  InboxItem,
  Recurring,
  Task,
} from './schema';
import type { Workspace } from './workspace';

export interface DayView {
  date: ISODate;
  weekday: Weekday;
  tasks: Task[];
  events: CalendarEvent[];
  open: number;
  done: number;
  /** Share of the day's tasks that are done, 0 to 1. */
  progress: number;
}

export interface WeekView {
  week: WeekId;
  days: DayView[];
  unsorted: Task[];
  /** The lines between tasks, for every day of the week. */
  dividers: Divider[];
  open: number;
}

/** The local calendar date an event starts on. */
function eventDate(event: CalendarEvent): ISODate {
  return event.allDay ? event.start.slice(0, 10) : today(new Date(event.start));
}

export function eventsOn(events: CalendarEvent[], date: ISODate): CalendarEvent[] {
  return events
    .filter((event) => {
      if (!event.allDay) return eventDate(event) === date;
      const start = event.start.slice(0, 10);
      const end = event.end.slice(0, 10);
      // All-day events end on the morning after their last day.
      return end > start ? date >= start && date < end : date === start;
    })
    .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.localeCompare(b.start));
}

export function progressOf(tasks: Task[]): number {
  const counted = tasks.filter((t) => t.status !== 'dropped');
  return counted.length ? counted.filter((t) => t.status === 'done').length / counted.length : 0;
}

export function weekView(ws: Workspace, week: WeekId): WeekView {
  const doc = ws.week(week);
  const events = ws.events.events;
  const days = weekDays(week).map((date): DayView => {
    const tasks = bucket(doc, date);
    const done = tasks.filter((t) => t.status === 'done').length;
    return {
      date,
      weekday: weekdayOf(date),
      tasks,
      events: eventsOn(events, date),
      open: tasks.length - done,
      done,
      progress: progressOf(tasks),
    };
  });
  const unsorted = bucket(doc, null);
  const open = doc.tasks.filter((t) => t.status === 'open').length;
  return { week, days, unsorted, dividers: doc.dividers, open };
}

export function findTask(ws: Workspace, week: WeekId, id: string): Task | undefined {
  return ws.week(week).tasks.find((t) => t.id === id);
}

export function recurringFor(ws: Workspace, task: Task): Recurring | undefined {
  return task.recurringId ? ws.recurring.find((r) => r.id === task.recurringId) : undefined;
}

export interface WrapUpPlan {
  /** Open one-off tasks, which the person can choose to move. */
  moving: Task[];
  /** Open recurring tasks, which are replaced by their next occurrence instead. */
  recurring: { task: Task; label: string; next: ISODate | null }[];
}

export function wrapUpPlan(ws: Workspace, week: WeekId): WrapUpPlan {
  const open = ws
    .week(week)
    .tasks.filter((t) => t.status === 'open')
    .sort((a, b) => (a.day ?? '9999').localeCompare(b.day ?? '9999') || a.order - b.order);
  const lastDay = weekDays(week)[6]!;
  return {
    moving: open.filter((t) => !t.recurringId),
    recurring: open
      .filter((t) => t.recurringId)
      .map((task) => {
        const rule = recurringFor(ws, task);
        return {
          task,
          label: rule ? shortLabel(rule.rule) : 'Recurring',
          next: rule ? nextOccurrence(rule.rule, rule.start, lastDay) : null,
        };
      }),
  };
}

export function projectName(ws: Workspace, id: string | null): string | null {
  return id ? (ws.projects.find((p) => p.id === id)?.name ?? null) : null;
}

/**
 * Where "move to the next day" sends a task: the day after its own, but never a day that has already passed.
 * A task with no day goes to today, or to Monday when its week has not started yet.
 */
export function nextDay(task: Pick<Task, 'day'>, week: WeekId, now: ISODate): ISODate {
  const next = task.day ? addDays(task.day, 1) : (weekDays(week)[0] ?? now);
  return next < now ? now : next;
}

/**
 * A day's list with finished tasks at the bottom, in the order they were finished, so the newest sits last.
 * Tasks named in `hold` stay where they are for now: a task that was ticked a moment ago keeps its place
 * until its tick-off moment has played.
 */
export function doneLast(tasks: Task[], hold: ReadonlySet<string> = new Set()): Task[] {
  const sunk = (task: Task) => task.status === 'done' && !hold.has(task.id);
  const finished = (task: Task) => Date.parse(task.completedAt ?? '') || 0;
  return [
    ...tasks.filter((task) => !sunk(task)),
    ...tasks.filter(sunk).sort((a, b) => finished(a) - finished(b)),
  ];
}

/** One row of a day's list: a task, or a line between two tasks. */
export type DayRow = { kind: 'task'; task: Task } | { kind: 'divider'; divider: Divider };

/** How a row is named in a day's list. A task goes by its id. */
export const rowKey = (row: DayRow) => (row.kind === 'task' ? row.task.id : lineKey(row.divider.id));

/**
 * A day's tasks with the lines between them, top to bottom as shown. `tasks` is the day as stored. Each
 * line starts a new chunk, and a finished task sinks to the bottom of its own chunk, not of the whole day.
 */
export function dayRows(tasks: Task[], dividers: Divider[], hold: ReadonlySet<string> = new Set()): DayRow[] {
  const lines = new Map(dividers.map((divider) => [divider.before, divider]));
  const rows: DayRow[] = [];
  let chunk: Task[] = [];
  const close = () => {
    for (const task of doneLast(chunk, hold)) rows.push({ kind: 'task', task });
    chunk = [];
  };
  tasks.forEach((task, index) => {
    const line = index > 0 ? lines.get(task.id) : undefined;
    if (line) {
      close();
      rows.push({ kind: 'divider', divider: line });
    }
    chunk.push(task);
  });
  close();
  return rows;
}

/** The author name the person's own comments carry. Every other author is an agent. */
export const PERSON = 'you';

export type HandOffState = 'new' | 'working' | 'needsYou' | 'done';

/** Comments made after the hand-off, or all of them when the hand-off time is not known. */
function sinceHandOff(task: Task): Comment[] {
  const since = task.assignedAt ? Date.parse(task.assignedAt) : NaN;
  return Number.isNaN(since) ? task.comments : task.comments.filter((c) => !(Date.parse(c.at) < since));
}

/**
 * Where a handed-off task stands, read from who spoke last. Agents leave a task open and say what is waiting
 * on the person (see AGENTS.md), so an open task whose agent had the last word needs the person.
 */
export function handOffState(task: Task): HandOffState {
  if (task.status === 'done') return 'done';
  const between = sinceHandOff(task).filter((c) => c.author === task.assignee || c.author === PERSON);
  const last = between[between.length - 1];
  if (last && last.author === task.assignee) return 'needsYou';
  return between.some((c) => c.author === task.assignee) ? 'working' : 'new';
}

/** One thing that came out of a voice note. */
export type Outcome =
  | { kind: 'pending'; item: InboxItem }
  | { kind: 'task'; week: WeekId; task: Task }
  | { kind: 'entry'; entry: Entry }
  | { kind: 'comment'; week: WeekId; task: Task; comment: Comment }
  | { kind: 'link'; link: ClaudeLink };

/** Where a voice note ended up: what is still waiting in the inbox and everything already filed. */
export function captureOutcomes(ws: Workspace, captureId: string, weeks: WeekId[]): Outcome[] {
  const outcomes: Outcome[] = ws.inbox
    .filter((item) => item.captureId === captureId)
    .map((item) => ({ kind: 'pending', item }));
  for (const week of weeks) {
    for (const task of ws.week(week).tasks) {
      if (task.captureId === captureId) outcomes.push({ kind: 'task', week, task });
      for (const comment of task.comments) {
        if (comment.captureId === captureId) outcomes.push({ kind: 'comment', week, task, comment });
      }
    }
  }
  for (const entry of ws.entries) if (entry.captureId === captureId) outcomes.push({ kind: 'entry', entry });
  for (const link of ws.links) if (link.captureId === captureId) outcomes.push({ kind: 'link', link });
  return outcomes;
}
