/**
 * Search across everything the person has put in: tasks in every week, finished ones included, and their
 * notes, decisions and references. An item matches when it contains every word of the query, in its own
 * text, its comments or the name of its Claude Project.
 */
import type { WeekId } from './dates';
import type { Entry, Task } from './schema';
import type { Workspace } from './workspace';

export interface TaskHit {
  week: WeekId;
  task: Task;
}

export interface SearchResults {
  open: TaskHit[];
  done: TaskHit[];
  dropped: TaskHit[];
  entries: Entry[];
  total: number;
}

/** Lower case and without accents, so "cafe" finds "Café". */
const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** When a task is due or was finished, for sorting. Tasks with no day sort by their week. */
const when = ({ week, task }: TaskHit) => task.completedAt?.slice(0, 10) ?? task.day ?? `${week}-9`;

export function search(ws: Workspace, weeks: WeekId[], query: string): SearchResults {
  const results: SearchResults = { open: [], done: [], dropped: [], entries: [], total: 0 };
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return results;

  const projects = new Map(ws.projects.map((project) => [project.id, project.name]));
  const matches = (...parts: (string | null | undefined)[]) => {
    const text = fold(parts.filter(Boolean).join('\n'));
    return words.every((word) => text.includes(word));
  };

  for (const week of weeks) {
    for (const task of ws.week(week).tasks) {
      const project = task.projectId ? projects.get(task.projectId) : undefined;
      if (matches(task.title, project, ...task.comments.map((comment) => comment.text)))
        results[task.status].push({ week, task });
    }
  }
  for (const entry of ws.entries) {
    const project = entry.projectId ? projects.get(entry.projectId) : undefined;
    if (matches(entry.text, project)) results.entries.push(entry);
  }

  // What is still to do reads soonest first; what is behind reads newest first.
  results.open.sort((a, b) => when(a).localeCompare(when(b)));
  results.done.sort((a, b) => when(b).localeCompare(when(a)));
  results.dropped.sort((a, b) => when(b).localeCompare(when(a)));
  results.entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  results.total = results.open.length + results.done.length + results.dropped.length + results.entries.length;
  return results;
}
