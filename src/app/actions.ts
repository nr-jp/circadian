/** Turns things a person does into commands. Shared by the week board, the task page and the inbox. */
import type { Command } from '../domain/commands';
import { weekIdOf, type ISODate, type WeekId } from '../domain/dates';
import { newId } from '../domain/ids';
import { firstOccurrenceFrom } from '../domain/recurrence';
import type { InboxItem, RepeatRule, Task } from '../domain/schema';
import type { Workspace } from '../domain/workspace';

export type Dispatch = (command: Command) => void;
const now = () => new Date().toISOString();

export function addTask(
  dispatch: Dispatch,
  week: WeekId,
  title: string,
  day: ISODate | null,
  projectId: string | null = null,
): void {
  const clean = title.trim();
  if (clean) dispatch({ type: 'task.add', week, id: newId(), title: clean, day, projectId, at: now() });
}

export function setDone(dispatch: Dispatch, week: WeekId, task: Task, done: boolean): void {
  dispatch({ type: 'task.status', week, id: task.id, status: done ? 'done' : 'open', at: now() });
}

export function dropTask(dispatch: Dispatch, week: WeekId, task: Task): void {
  dispatch({ type: 'task.status', week, id: task.id, status: 'dropped', at: now() });
}

/** Moves a task to a day, or to Unsorted in a given week. Returns the week it ends up in. */
export function moveTask(
  dispatch: Dispatch,
  from: WeekId,
  id: string,
  target: { day: ISODate } | { unsortedIn: WeekId },
  before?: string | null,
  under?: string,
): WeekId {
  const day = 'day' in target ? target.day : null;
  const to = 'day' in target ? weekIdOf(target.day) : target.unsortedIn;
  dispatch({ type: 'task.move', from, to, id, day, before, ...(under ? { under } : {}) });
  return to;
}

export function comment(dispatch: Dispatch, week: WeekId, id: string, text: string): void {
  const clean = text.trim();
  if (clean)
    dispatch({
      type: 'task.comment',
      week,
      id,
      comment: { id: newId(), author: 'you', text: clean, at: now() },
    });
}

/**
 * Sets, changes or stops a task's repeat. The task becomes the first occurrence under the rule, so it moves
 * to the rule's first day if it is not already on one. With `restart`, the series begins again from the
 * task's own day. Returns the week the task is in afterwards.
 */
export function setRepeat(
  dispatch: Dispatch,
  ws: Workspace,
  week: WeekId,
  task: Task,
  rule: RepeatRule | null,
  today: ISODate,
  restart = false,
): WeekId {
  const existing = ws.recurring.find((r) => r.id === task.recurringId);
  const here = task.day ?? task.occurrence ?? today;
  // A rule never starts later than the task it is set on.
  const start = restart || !existing || here < existing.start ? here : existing.start;
  const anchor = rule ? firstOccurrenceFrom(rule, start, here) : null;
  dispatch({
    type: 'task.repeat',
    week,
    id: task.id,
    recurringId: task.recurringId ?? newId(),
    rule,
    today,
    at: now(),
    ...(rule ? { start } : {}),
    ...(anchor ? { anchor } : {}),
  });
  // An open task follows its rule, which can carry it into another week.
  return anchor && task.status === 'open' ? weekIdOf(anchor) : week;
}

/** Hands a task to an agent, or takes it back with `null`. */
export function assign(dispatch: Dispatch, week: WeekId, id: string, assignee: string | null): void {
  dispatch({ type: 'task.assign', week, id, assignee, at: now() });
}

/** Hands a task to an agent. Instructions, if any, are saved as a comment so every agent reads them. */
export function handOff(
  dispatch: Dispatch,
  week: WeekId,
  id: string,
  assignee: string,
  day: ISODate | null,
  instructions = '',
): void {
  const text = instructions.trim();
  const at = now();
  dispatch({
    type: 'task.handOff',
    week,
    id,
    assignee,
    day,
    at,
    ...(text ? { note: { id: newId(), author: 'you', text, at } } : {}),
  });
}

/** Says yes to something waiting in Captures. Returns the week a task was filed in. */
export function confirmInbox(
  dispatch: Dispatch,
  item: InboxItem,
  currentWeek: WeekId,
  override: Partial<Pick<InboxItem, 'projectId' | 'day' | 'type' | 'text'>> & {
    assignee?: string | null;
  } = {},
): WeekId {
  const text = override.text?.replace(/\s+/g, ' ').trim();
  const type = override.type ?? item.type;
  const day = type === 'task' ? (override.day !== undefined ? override.day : item.day) : null;
  const week = day ? weekIdOf(day) : currentWeek;
  dispatch({
    type: 'inbox.confirm',
    id: item.id,
    ...(text && text !== item.text ? { text } : {}),
    itemType: type,
    projectId: override.projectId !== undefined ? override.projectId : item.projectId,
    day,
    assignee:
      type === 'task'
        ? ((override.assignee !== undefined ? override.assignee : item.assignee) ?? null)
        : null,
    week,
    newId: newId(),
    at: now(),
  });
  return week;
}
