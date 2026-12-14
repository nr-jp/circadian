/**
 * Dividers: lines a person puts between tasks to split a day into chunks.
 *
 * A divider is not a task. It is stored beside the week's tasks and points at the task it sits above, so
 * there is nothing to tick, count, search, wrap up or hand over. A line always has a task above it and a
 * task below it: one that ends up at the top of a day, or with nothing under it, is removed.
 */
import type { ISODate } from './dates';
import type { Task, WeekDoc } from './schema';

/** How a line is named among a day's rows, so it can sit in the same list as task ids. */
export const lineKey = (id: string) => `line/${id}`;

/** The tasks a day shows, top to bottom as stored. Dropped tasks are not shown. */
function shown(doc: WeekDoc, day: ISODate | null): Task[] {
  return doc.tasks.filter((t) => t.day === day && t.status !== 'dropped').sort((a, b) => a.order - b.order);
}

const shownTask = (doc: WeekDoc, id: string) => doc.tasks.find((t) => t.id === id && t.status !== 'dropped');

/**
 * Called before a task leaves its place. A line that sat above it stays where it was, by moving onto the
 * next task of that day. If there is no next task, or that one already has a line, the line goes.
 */
export function release(doc: WeekDoc, task: Task): void {
  const line = doc.dividers.find((d) => d.before === task.id);
  if (!line) return;
  const list = shown(doc, task.day);
  const next = list[list.findIndex((t) => t.id === task.id) + 1];
  if (next && !doc.dividers.some((d) => d.before === next.id)) line.before = next.id;
  else doc.dividers = doc.dividers.filter((d) => d !== line);
}

/**
 * Keeps a week's lines true to its tasks. Runs on every save, with the week as it was before the change.
 *
 * When a task is dropped, or moved to another day or week, by a change that did not itself touch the line
 * above it, the line stays in place by moving onto the next task of that day. Then every line that no
 * longer makes sense is removed: one with no task, one at the very top of a day, or a second line above
 * the same task.
 */
export function settle(doc: WeekDoc, old?: WeekDoc): void {
  if (!doc.dividers.length) return;
  for (const line of old ? doc.dividers : []) {
    const was = old!.dividers.find((d) => d.id === line.id);
    if (!was || was.before !== line.before) continue;
    const before = shownTask(old!, line.before);
    const now = shownTask(doc, line.before);
    if (!before || (now && now.day === before.day)) continue;
    const list = shown(old!, before.day);
    const next = list
      .slice(list.findIndex((t) => t.id === before.id) + 1)
      .find((t) => shownTask(doc, t.id)?.day === before.day);
    line.before = next && !doc.dividers.some((d) => d !== line && d.before === next.id) ? next.id : '';
  }
  const taken = new Set<string>();
  doc.dividers = doc.dividers.filter((line) => {
    const task = shownTask(doc, line.before);
    if (!task || taken.has(task.id) || shown(doc, task.day)[0]?.id === task.id) return false;
    taken.add(task.id);
    return true;
  });
}
