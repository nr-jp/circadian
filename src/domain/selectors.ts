/** Read-only questions the screens ask of the data. */
import { today, weekDays, weekdayOf, type ISODate, type WeekId, type Weekday } from './dates';
import { bucket } from './commands';
import { nextOccurrence, shortLabel } from './recurrence';
import type { CalendarEvent, ClaudeLink, Comment, Entry, InboxItem, Recurring, Task } from './schema';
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
  return { week, days, unsorted, open };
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

/** The author name the person's own comments carry. Every other author is an agent. */
export const PERSON = 'you';

/** A list of tasks split by who does them. */
export interface OwnerSplit {
  mine: Task[];
  handed: Task[];
}

export function byOwner(tasks: Task[]): OwnerSplit {
  return { mine: tasks.filter((t) => !t.assignee), handed: tasks.filter((t) => t.assignee) };
}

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

/** The last thing the task's agent said on it since it was handed over. */
export function lastReport(task: Task): Comment | undefined {
  return sinceHandOff(task)
    .filter((c) => c.author === task.assignee)
    .pop();
}

export function agentName(ws: Workspace, id: string): string {
  return ws.agents.find((agent) => agent.id === id)?.name ?? id;
}

/** True when a listed agent holds a task, or has written on one, in any of the given weeks. */
export function agentsInUse(ws: Workspace, weeks: WeekId[]): boolean {
  const ids = new Set(ws.agents.map((agent) => agent.id));
  if (!ids.size) return false;
  return weeks.some((week) =>
    ws
      .week(week)
      .tasks.some(
        (t) =>
          t.status !== 'dropped' &&
          ((t.assignee !== undefined && ids.has(t.assignee)) || t.comments.some((c) => ids.has(c.author))),
      ),
  );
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
