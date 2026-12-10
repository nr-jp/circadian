/** Turns things a person does into commands. Shared by the week board, the task page and the inbox. */
import type { Command } from '../domain/commands';
import { weekIdOf, type ISODate, type WeekId } from '../domain/dates';
import { newId } from '../domain/ids';
import type { InboxItem, Task } from '../domain/schema';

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
): WeekId {
  const day = 'day' in target ? target.day : null;
  const to = 'day' in target ? weekIdOf(target.day) : target.unsortedIn;
  dispatch({ type: 'task.move', from, to, id, day, before });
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

export function confirmInbox(
  dispatch: Dispatch,
  item: InboxItem,
  currentWeek: WeekId,
  override: Partial<Pick<InboxItem, 'projectId' | 'day' | 'type'>> & { assignee?: string | null } = {},
): void {
  const type = override.type ?? item.type;
  const day = type === 'task' ? (override.day !== undefined ? override.day : item.day) : null;
  dispatch({
    type: 'inbox.confirm',
    id: item.id,
    itemType: type,
    projectId: override.projectId !== undefined ? override.projectId : item.projectId,
    day,
    assignee:
      type === 'task'
        ? ((override.assignee !== undefined ? override.assignee : item.assignee) ?? null)
        : null,
    week: day ? weekIdOf(day) : currentWeek,
    newId: newId(),
    at: now(),
  });
}
