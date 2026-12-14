/**
 * Every change a person can make, as plain data.
 *
 * Commands are applied to a Workspace by `apply`, which is pure and safe to run more than once. That is what
 * makes offline queues and conflict retries work: when a save collides with a change Claude made, the same
 * command is simply applied again on top of the newer files. It is also the seam for a future server, where
 * these same commands would be sent to an API instead.
 */
import { addDays, diffDays, weekDays, weekIdOf, type ISODate, type WeekId } from './dates';
import { occurrencesBetween } from './recurrence';
import type {
  Agent,
  CalendarConfig,
  ClaudeLink,
  Comment,
  Divider,
  EntryType,
  Recurring,
  RepeatRule,
  Task,
  TaskStatus,
  WeekDoc,
} from './schema';
import { arrange, release } from './dividers';
import { paths, Workspace } from './workspace';

export type Command =
  | { type: 'setup.init'; at: string; files: Record<string, string> }
  | { type: 'files.write'; files: Record<string, string> }
  | {
      type: 'task.add';
      week: WeekId;
      id: string;
      title: string;
      day: ISODate | null;
      projectId: string | null;
      at: string;
    }
  | { type: 'task.edit'; week: WeekId; id: string; title?: string; projectId?: string | null }
  | { type: 'task.status'; week: WeekId; id: string; status: TaskStatus; at: string }
  | {
      type: 'task.move';
      from: WeekId;
      to: WeekId;
      id: string;
      day: ISODate | null;
      before?: string | null;
      /** The divider the task was dropped directly under. That line then sits above this task. */
      under?: string;
    }
  /**
   * Dividers split a day into chunks. `before` is the task the line sits above. `rows` is that day as it
   * is on screen after the change, task ids and line keys from top to bottom, so finished tasks that have
   * sunk to the bottom of a chunk stay on the side of the line they are shown on.
   */
  | { type: 'divider.add'; week: WeekId; id: string; before: string; label?: string; rows?: string[] }
  | { type: 'divider.move'; week: WeekId; id: string; before: string; rows?: string[] }
  | { type: 'divider.label'; week: WeekId; id: string; label: string }
  | { type: 'divider.remove'; week: WeekId; id: string }
  | { type: 'task.assign'; week: WeekId; id: string; assignee: string | null; at?: string }
  | {
      /** Hands a task to an agent in one step: who, which day, and what the person wants them to know. */
      type: 'task.handOff';
      week: WeekId;
      id: string;
      assignee: string;
      day: ISODate | null;
      note?: Comment;
      at: string;
    }
  | { type: 'task.comment'; week: WeekId; id: string; comment: Comment }
  | { type: 'task.commentEdit'; week: WeekId; id: string; commentId: string; text: string; at: string }
  | { type: 'task.commentDelete'; week: WeekId; id: string; commentId: string }
  | {
      type: 'task.repeat';
      week: WeekId;
      id: string;
      recurringId: string;
      rule: RepeatRule | null;
      today: ISODate;
      at: string;
      /** A new first day for a rule that already exists, when the whole series is moved. */
      start?: ISODate;
      /**
       * The day this task belongs on under the rule: its first occurrence from where the task sits. The task
       * moves there and becomes that occurrence, so changing a repeat never leaves a second copy behind.
       */
      anchor?: ISODate;
    }
  | { type: 'week.materialize'; week: WeekId }
  | { type: 'week.wrapUp'; from: WeekId; to: WeekId; ids: string[]; mode: WrapUpMode }
  | {
      type: 'inbox.confirm';
      id: string;
      /** The person's own wording, when they changed what Claude wrote before saying yes. */
      text?: string;
      itemType: EntryType;
      projectId: string | null;
      day: ISODate | null;
      assignee?: string | null;
      week: WeekId;
      newId: string;
      at: string;
    }
  | { type: 'inbox.dismiss'; id: string }
  | { type: 'project.save'; id: string; name: string }
  | { type: 'project.archive'; id: string; archived: boolean }
  | { type: 'agents.save'; agents: Agent[] }
  | { type: 'project.link'; id: string; claudeUrl: string | null }
  | { type: 'link.add'; link: ClaudeLink }
  | { type: 'link.remove'; id: string }
  | { type: 'calendars.save'; calendars: CalendarConfig[] };

export type WrapUpMode = 'unsorted' | 'sameDays';

/** The files a command reads or writes. Storage loads exactly these before applying it. */
export function pathsFor(command: Command): string[] {
  switch (command.type) {
    case 'setup.init':
      return [
        paths.meta,
        paths.projects,
        paths.calendars,
        paths.inbox,
        paths.recurring,
        ...Object.keys(command.files),
      ];
    case 'files.write':
      return Object.keys(command.files);
    case 'task.add':
    case 'task.edit':
    case 'task.status':
    case 'task.comment':
    case 'task.commentEdit':
    case 'task.commentDelete':
    case 'divider.add':
    case 'divider.move':
    case 'divider.label':
    case 'divider.remove':
      return [paths.week(command.week)];
    case 'task.move':
      return [...new Set([paths.week(command.from), paths.week(command.to)])];
    case 'task.repeat':
      return [
        ...new Set([
          paths.week(command.week),
          ...(command.anchor ? [paths.week(weekIdOf(command.anchor))] : []),
        ]),
        paths.recurring,
      ];
    case 'task.assign':
    case 'task.handOff':
    case 'week.materialize':
      return [paths.week(command.week), paths.recurring];
    case 'week.wrapUp':
      return [paths.week(command.from), paths.week(command.to), paths.recurring];
    case 'inbox.confirm':
      return [paths.inbox, paths.entries, paths.week(command.week)];
    case 'inbox.dismiss':
      return [paths.inbox];
    case 'project.save':
    case 'project.archive':
    case 'project.link':
      return [paths.projects];
    case 'link.add':
    case 'link.remove':
      return [paths.links];
    case 'agents.save':
      return [paths.agents];
    case 'calendars.save':
      return [paths.calendars];
  }
}

const byOrder = (a: Task, b: Task) => a.order - b.order;
const occurrenceKey = (recurringId: string, date: ISODate) => `${recurringId}@${date}`;

/** Tasks planned for one day of a week, or its Unsorted list when `day` is null, in display order. */
export function bucket(doc: WeekDoc, day: ISODate | null): Task[] {
  return doc.tasks.filter((t) => t.day === day && t.status !== 'dropped').sort(byOrder);
}

/** Puts a task into a bucket, before `before` or at the end, and renumbers that bucket. */
function place(doc: WeekDoc, task: Task, day: ISODate | null, before?: string | null): void {
  const others = doc.tasks.filter((t) => t.id !== task.id);
  const list = others.filter((t) => t.day === day).sort(byOrder);
  const index = before ? list.findIndex((t) => t.id === before) : -1;
  task.day = day;
  list.splice(index < 0 ? list.length : index, 0, task);
  list.forEach((t, i) => (t.order = i));
  doc.tasks = [...others.filter((t) => t.day !== day), ...list];
}

function newTask(
  fields: Pick<Task, 'id' | 'title' | 'day' | 'projectId' | 'createdAt'> & Partial<Task>,
): Task {
  return { status: 'open', order: 0, comments: [], moves: 0, ...fields };
}

/** Recurring occurrences that belong in this week and have not been created yet. */
export function missingOccurrences(ws: Workspace, week: WeekId): { rule: Recurring; date: ISODate }[] {
  const doc = ws.week(week);
  const days = weekDays(week);
  const made = new Set(doc.generated);
  for (const t of doc.tasks)
    if (t.recurringId && t.occurrence) made.add(occurrenceKey(t.recurringId, t.occurrence));
  return ws.recurring.flatMap((rule) =>
    occurrencesBetween(rule.rule, rule.start, days[0]!, days[6]!)
      .filter((date) => !made.has(occurrenceKey(rule.id, date)))
      .map((date) => ({ rule, date })),
  );
}

/** True for an occurrence the app made ahead of time that the person has not ticked, moved or commented on. */
function untouched(task: Task): boolean {
  return (
    task.id === `${task.recurringId}-${task.occurrence}` &&
    task.status === 'open' &&
    task.day === task.occurrence &&
    task.moves === 0 &&
    task.comments.length === 0
  );
}

/** Another open task of the same repeat that the person has put on the same day as this occurrence. */
function standIn(doc: WeekDoc, task: Task): Task | undefined {
  return doc.tasks.find(
    (other) =>
      other.id !== task.id &&
      other.recurringId === task.recurringId &&
      other.day === task.day &&
      other.status === 'open' &&
      !untouched(other),
  );
}

/**
 * Occurrences the app created ahead of time that no longer belong, and that nobody has touched. Either their
 * rule was changed or removed, or the person moved another task of the same repeat onto that day, which then
 * stands in for it: a repeat never shows twice on one day. An occurrence that was ticked, moved or commented
 * on is the person's now and is left alone.
 */
export function staleOccurrences(ws: Workspace, week: WeekId): Task[] {
  const rules = new Map(ws.recurring.map((rule) => [rule.id, rule]));
  const doc = ws.week(week);
  return doc.tasks.filter((task) => {
    const { recurringId, occurrence } = task;
    if (!recurringId || !occurrence || !untouched(task)) return false;
    const rule = rules.get(recurringId);
    if (!rule || !occurrencesBetween(rule.rule, rule.start, occurrence, occurrence).length) return true;
    return standIn(doc, task) !== undefined;
  });
}

function materialize(ws: Workspace, week: WeekId): void {
  const stale = staleOccurrences(ws, week);
  if (stale.length) {
    const cleared = ws.week(week);
    const gone = new Set(stale.map((task) => task.id));
    // A task that stands in for an occurrence becomes that occurrence, and its day stays marked as made.
    const kept = new Set<string>();
    for (const task of cleared.tasks) {
      if (!gone.has(task.id)) continue;
      const other = standIn(cleared, task);
      if (!other || !task.occurrence) continue;
      other.occurrence = task.occurrence;
      kept.add(occurrenceKey(task.recurringId ?? '', task.occurrence));
    }
    const keys = new Set(
      stale
        .map((task) => occurrenceKey(task.recurringId ?? '', task.occurrence ?? ''))
        .filter((key) => !kept.has(key)),
    );
    cleared.tasks = cleared.tasks.filter((task) => !gone.has(task.id));
    cleared.generated = cleared.generated.filter((key) => !keys.has(key));
    ws.saveWeek(cleared);
  }
  const missing = missingOccurrences(ws, week);
  if (!missing.length) return;
  const doc = ws.week(week);
  for (const { rule, date } of missing) {
    const task = newTask({
      // A deterministic id, so two devices creating the same occurrence produce the same task.
      id: `${rule.id}-${date}`,
      title: rule.title,
      day: date,
      projectId: rule.projectId,
      createdAt: `${date}T00:00:00.000Z`,
      recurringId: rule.id,
      occurrence: date,
      ...(rule.assignee ? { assignee: rule.assignee } : {}),
    });
    place(doc, task, date);
    doc.generated.push(occurrenceKey(rule.id, date));
  }
  ws.saveWeek(doc);
}

/**
 * Sets who does a task, and when it changed hands, so what an agent says afterwards can be told apart from
 * what was said before. A recurring task stays with the same agent from one occurrence to the next.
 */
function setAssignee(ws: Workspace, task: Task, assignee: string | null, at?: string): void {
  if ((task.assignee ?? null) !== assignee) {
    if (assignee && at) task.assignedAt = at;
    else delete task.assignedAt;
  }
  if (assignee) task.assignee = assignee;
  else delete task.assignee;
  const rules = ws.recurring;
  const rule = rules.find((r) => r.id === task.recurringId);
  if (!rule || (rule.assignee ?? null) === assignee) return;
  if (assignee) rule.assignee = assignee;
  else delete rule.assignee;
  ws.saveRecurring(rules);
}

export function apply(ws: Workspace, command: Command): void {
  switch (command.type) {
    case 'setup.init': {
      if (!ws.meta) ws.saveMeta({ schemaVersion: 1, createdAt: command.at });
      if (!ws.exists(paths.projects)) ws.saveProjects([]);
      if (!ws.exists(paths.calendars)) ws.saveCalendars([]);
      if (!ws.exists(paths.inbox)) ws.saveInbox([]);
      if (!ws.exists(paths.recurring)) ws.saveRecurring([]);
      for (const [path, text] of Object.entries(command.files))
        if (ws.text(path) !== text) ws.writeText(path, text);
      return;
    }
    case 'files.write': {
      for (const [path, text] of Object.entries(command.files))
        if (ws.text(path) !== text) ws.writeText(path, text);
      return;
    }
    case 'task.add': {
      const doc = ws.week(command.week);
      if (doc.tasks.some((t) => t.id === command.id)) return;
      const task = newTask({
        id: command.id,
        title: command.title,
        day: command.day,
        projectId: command.projectId,
        createdAt: command.at,
      });
      place(doc, task, command.day);
      ws.saveWeek(doc);
      return;
    }
    case 'task.edit': {
      const doc = ws.week(command.week);
      const task = doc.tasks.find((t) => t.id === command.id);
      if (!task) return;
      if (command.title !== undefined) task.title = command.title;
      if (command.projectId !== undefined) task.projectId = command.projectId;
      ws.saveWeek(doc);
      return;
    }
    case 'task.status': {
      const doc = ws.week(command.week);
      const task = doc.tasks.find((t) => t.id === command.id);
      if (!task || task.status === command.status) return;
      task.status = command.status;
      if (command.status === 'done') task.completedAt = command.at;
      else delete task.completedAt;
      ws.saveWeek(doc);
      return;
    }
    case 'task.move': {
      const from = ws.week(command.from);
      const task = from.tasks.find((t) => t.id === command.id);
      if (!task) return;
      const to = command.from === command.to ? from : ws.week(command.to);
      // A line above the task stays where it is. The task does not carry it along.
      release(from, task);
      if (to !== from || task.day !== command.day) task.moves += 1;
      if (to !== from) from.tasks = from.tasks.filter((t) => t.id !== task.id);
      place(to, task, command.day, command.before);
      const line = command.under ? to.dividers.find((d) => d.id === command.under) : undefined;
      if (line) line.before = task.id;
      ws.saveWeek(from);
      if (to !== from) ws.saveWeek(to);
      return;
    }
    case 'divider.add': {
      const doc = ws.week(command.week);
      const task = doc.tasks.find((t) => t.id === command.before && t.status !== 'dropped');
      if (!task || doc.dividers.some((d) => d.id === command.id)) return;
      if (!command.rows && doc.dividers.some((d) => d.before === task.id)) return;
      const label = command.label?.replace(/\s+/g, ' ').trim();
      doc.dividers.push({ id: command.id, before: task.id, ...(label ? { label } : {}) });
      if (command.rows) arrange(doc, task.day, command.rows);
      ws.saveWeek(doc);
      return;
    }
    case 'divider.move': {
      const doc = ws.week(command.week);
      const line = doc.dividers.find((d) => d.id === command.id);
      const task = doc.tasks.find((t) => t.id === command.before && t.status !== 'dropped');
      const from = doc.tasks.find((t) => t.id === line?.before);
      // A line stays within its day, and never lands on a task that already has one.
      if (!line || !task || !from || from.day !== task.day) return;
      if (doc.dividers.some((d) => d !== line && d.before === task.id)) return;
      line.before = task.id;
      if (command.rows) arrange(doc, task.day, command.rows);
      ws.saveWeek(doc);
      return;
    }
    case 'divider.label': {
      const doc = ws.week(command.week);
      const line = doc.dividers.find((d) => d.id === command.id);
      const label = command.label.replace(/\s+/g, ' ').trim();
      if (!line || (line.label ?? '') === label) return;
      if (label) line.label = label;
      else delete line.label;
      ws.saveWeek(doc);
      return;
    }
    case 'divider.remove': {
      const doc = ws.week(command.week);
      if (!doc.dividers.some((d) => d.id === command.id)) return;
      doc.dividers = doc.dividers.filter((d) => d.id !== command.id);
      ws.saveWeek(doc);
      return;
    }
    case 'task.comment': {
      const doc = ws.week(command.week);
      const task = doc.tasks.find((t) => t.id === command.id);
      if (!task || task.comments.some((c) => c.id === command.comment.id)) return;
      task.comments.push(command.comment);
      ws.saveWeek(doc);
      return;
    }
    case 'task.assign': {
      const doc = ws.week(command.week);
      const task = doc.tasks.find((t) => t.id === command.id);
      if (!task || (task.assignee ?? null) === command.assignee) return;
      setAssignee(ws, task, command.assignee, command.at);
      ws.saveWeek(doc);
      return;
    }
    case 'task.handOff': {
      const doc = ws.week(command.week);
      const task = doc.tasks.find((t) => t.id === command.id);
      if (!task) return;
      if (task.day !== command.day) {
        task.moves += 1;
        place(doc, task, command.day);
      }
      const note = command.note;
      if (note && !task.comments.some((c) => c.id === note.id)) task.comments.push(note);
      setAssignee(ws, task, command.assignee, command.at);
      ws.saveWeek(doc);
      return;
    }
    case 'task.commentEdit': {
      const doc = ws.week(command.week);
      const found = doc.tasks
        .find((t) => t.id === command.id)
        ?.comments.find((c) => c.id === command.commentId);
      const text = command.text.trim();
      if (!found || !text || found.text === text) return;
      found.text = text;
      found.editedAt = command.at;
      ws.saveWeek(doc);
      return;
    }
    case 'task.commentDelete': {
      const doc = ws.week(command.week);
      const task = doc.tasks.find((t) => t.id === command.id);
      if (!task?.comments.some((c) => c.id === command.commentId)) return;
      task.comments = task.comments.filter((c) => c.id !== command.commentId);
      ws.saveWeek(doc);
      return;
    }
    case 'task.repeat': {
      const doc = ws.week(command.week);
      const task = doc.tasks.find((t) => t.id === command.id);
      if (!task) return;
      const rules = ws.recurring;
      const existing = rules.find((r) => r.id === task.recurringId);
      if (!command.rule) {
        if (!task.recurringId) return;
        ws.saveRecurring(rules.filter((r) => r.id !== task.recurringId));
        delete task.recurringId;
        delete task.occurrence;
      } else if (existing) {
        existing.rule = command.rule;
        if (command.start) existing.start = command.start;
        existing.title = task.title;
        existing.projectId = task.projectId;
        if (task.assignee) existing.assignee = task.assignee;
        else delete existing.assignee;
        ws.saveRecurring(rules);
      } else {
        const start = command.start ?? task.day ?? command.today;
        rules.push({
          id: command.recurringId,
          title: task.title,
          projectId: task.projectId,
          rule: command.rule,
          start,
          createdAt: command.at,
          ...(task.assignee ? { assignee: task.assignee } : {}),
        });
        task.recurringId = command.recurringId;
        task.occurrence = start;
        doc.generated.push(occurrenceKey(command.recurringId, start));
        ws.saveRecurring(rules);
      }
      // The task becomes the rule's occurrence on `anchor` and moves there, into another week if need be.
      const anchor = command.rule && task.status === 'open' ? command.anchor : undefined;
      const target = anchor ? weekIdOf(anchor) : command.week;
      if (anchor && task.recurringId) {
        const key = occurrenceKey(task.recurringId, anchor);
        // The app may already have made a task for that day. If nobody has touched it, this one takes its place.
        const double = (t: Task) =>
          t.id !== task.id && t.recurringId === task.recurringId && t.occurrence === anchor && untouched(t);
        task.occurrence = anchor;
        if (target === command.week) {
          doc.tasks = doc.tasks.filter((t) => !double(t));
          if (task.day !== anchor) place(doc, task, anchor);
          if (!doc.generated.includes(key)) doc.generated.push(key);
        } else {
          doc.tasks = doc.tasks.filter((t) => t.id !== task.id);
          const to = ws.week(target);
          to.tasks = to.tasks.filter((t) => !double(t));
          place(to, task, anchor);
          if (!to.generated.includes(key)) to.generated.push(key);
          ws.saveWeek(to);
        }
      }
      ws.saveWeek(doc);
      materialize(ws, command.week);
      if (target !== command.week) materialize(ws, target);
      return;
    }
    case 'week.materialize': {
      materialize(ws, command.week);
      return;
    }
    case 'week.wrapUp': {
      if (command.from === command.to) return;
      const from = ws.week(command.from);
      const to = ws.week(command.to);
      const shift = diffDays(weekDays(command.to)[0]!, weekDays(command.from)[0]!);
      const chosen = new Set(command.ids);
      const sameDays = command.mode === 'sameDays';
      const lines = new Map(from.dividers.map((line) => [line.before, line]));
      // Day by day, then Unsorted, top to bottom: the order the wrap-up lists them in.
      const days = [...new Set(from.tasks.map((t) => t.day))].sort((a, b) =>
        (a ?? '9999').localeCompare(b ?? '9999'),
      );
      // Whether the last chunk sent to Unsorted, where every day ends up in one list, began with one of
      // the person's own lines. The next day's tasks then start a chunk of their own, so they do not
      // end up under that line.
      let underLine = false;
      for (const day of days) {
        // The last line passed since a task was moved. It goes along, above the next task that moves.
        let crossed: Divider | undefined;
        let first = true;
        for (const task of bucket(from, day)) {
          crossed = lines.get(task.id) ?? crossed;
          if (task.status !== 'open') continue;
          if (task.recurringId) {
            // Recurring tasks do not pile up. The missed one closes and the next one arrives on its own day.
            task.status = 'dropped';
            task.missed = true;
            continue;
          }
          if (!chosen.has(task.id)) continue;
          from.tasks = from.tasks.filter((t) => t.id !== task.id);
          task.moves += 1;
          place(to, task, sameDays && day ? addDays(day, shift) : null);
          const split = crossed !== undefined || (!sameDays && first && underLine);
          if (split && !to.dividers.some((line) => line.before === task.id)) {
            const label = crossed?.label;
            // Named after the task, so doing the same wrap-up twice gives the same result.
            let id = `wrap-${task.id}`;
            while (to.dividers.some((line) => line.id === id)) id += '-';
            to.dividers.push({ id, before: task.id, ...(label ? { label } : {}) });
          }
          if (split) underLine = crossed !== undefined;
          crossed = undefined;
          first = false;
        }
      }
      ws.saveWeek(from);
      ws.saveWeek(to);
      materialize(ws, command.to);
      return;
    }
    case 'inbox.confirm': {
      const inbox = ws.inbox;
      const item = inbox.find((i) => i.id === command.id);
      if (!item) return;
      ws.saveInbox(inbox.filter((i) => i.id !== command.id));
      const text = command.text?.replace(/\s+/g, ' ').trim() || item.text;
      if (command.itemType === 'task') {
        const doc = ws.week(command.week);
        if (doc.tasks.some((t) => t.id === command.newId)) return;
        const task = newTask({
          id: command.newId,
          title: text,
          day: command.day,
          projectId: command.projectId,
          createdAt: command.at,
          captureId: item.captureId,
          ...(command.assignee ? { assignee: command.assignee, assignedAt: command.at } : {}),
        });
        place(doc, task, command.day);
        ws.saveWeek(doc);
      } else {
        const entries = ws.entries;
        if (entries.some((e) => e.id === command.newId)) return;
        entries.push({
          id: command.newId,
          type: command.itemType,
          text,
          projectId: command.projectId,
          createdAt: command.at,
          captureId: item.captureId,
        });
        ws.saveEntries(entries);
      }
      return;
    }
    case 'inbox.dismiss': {
      const inbox = ws.inbox;
      if (!inbox.some((i) => i.id === command.id)) return;
      ws.saveInbox(inbox.filter((i) => i.id !== command.id));
      return;
    }
    case 'project.save': {
      const projects = ws.projects;
      const name = command.name.trim();
      if (!name) return;
      const existing = projects.find((p) => p.id === command.id);
      if (existing) existing.name = name;
      else projects.push({ id: command.id, name });
      ws.saveProjects(projects);
      return;
    }
    case 'project.archive': {
      const projects = ws.projects;
      const project = projects.find((p) => p.id === command.id);
      if (!project) return;
      if (command.archived) project.archived = true;
      else delete project.archived;
      ws.saveProjects(projects);
      return;
    }
    case 'project.link': {
      const projects = ws.projects;
      const project = projects.find((p) => p.id === command.id);
      if (!project) return;
      if (command.claudeUrl) project.claudeUrl = command.claudeUrl;
      else delete project.claudeUrl;
      ws.saveProjects(projects);
      return;
    }
    case 'link.add': {
      const links = ws.links;
      if (links.some((l) => l.id === command.link.id || l.url === command.link.url)) return;
      ws.saveLinks([...links, command.link]);
      return;
    }
    case 'link.remove': {
      const links = ws.links;
      if (!links.some((l) => l.id === command.id)) return;
      ws.saveLinks(links.filter((l) => l.id !== command.id));
      return;
    }
    case 'agents.save': {
      ws.saveAgents(command.agents);
      return;
    }
    case 'calendars.save': {
      ws.saveCalendars(command.calendars);
      return;
    }
  }
}

/** A short commit message, so the repository history reads as a plain log of what happened. */
export function describe(command: Command): string {
  switch (command.type) {
    case 'setup.init':
      return 'Set up Circadian';
    case 'files.write':
      return `Update ${Object.keys(command.files).join(', ')}`;
    case 'task.add':
      return `Add task: ${command.title}`;
    case 'task.edit':
      return 'Edit task';
    case 'task.status':
      return command.status === 'done'
        ? 'Complete task'
        : command.status === 'dropped'
          ? 'Drop task'
          : 'Reopen task';
    case 'task.move':
      return command.from === command.to ? 'Move task' : `Move task to ${command.to}`;
    case 'task.assign':
      return command.assignee ? `Hand task to ${command.assignee}` : 'Take task back';
    case 'task.handOff':
      return `Hand task to ${command.assignee}`;
    case 'divider.add':
      return 'Add divider';
    case 'divider.move':
      return 'Move divider';
    case 'divider.label':
      return command.label.trim() ? `Name divider: ${command.label.trim()}` : 'Clear divider name';
    case 'divider.remove':
      return 'Remove divider';
    case 'task.comment':
      return 'Comment on task';
    case 'task.commentEdit':
      return 'Edit comment';
    case 'task.commentDelete':
      return 'Delete comment';
    case 'task.repeat':
      return command.rule ? 'Set task to repeat' : 'Stop task repeating';
    case 'week.materialize':
      return `Add recurring tasks to ${command.week}`;
    case 'week.wrapUp':
      return `Wrap up ${command.from}`;
    case 'inbox.confirm':
      return `Confirm ${command.itemType} from inbox`;
    case 'inbox.dismiss':
      return 'Dismiss inbox item';
    case 'project.save':
      return `Save Claude Project: ${command.name}`;
    case 'project.archive':
      return command.archived ? 'Archive Claude Project' : 'Restore Claude Project';
    case 'project.link':
      return 'Link Claude Project';
    case 'link.add':
      return `Add link: ${command.link.title}`;
    case 'link.remove':
      return 'Remove link';
    case 'agents.save':
      return 'Update agents';
    case 'calendars.save':
      return 'Update calendars';
  }
}
