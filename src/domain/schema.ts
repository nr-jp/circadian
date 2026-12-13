/**
 * The shape of everything stored in a person's data repository.
 *
 * Files are also written by Claude, outside this app, so every read is validated. A bad item is dropped
 * rather than taking the whole file down with it.
 */
import { z } from 'zod';
import { isISODate, isWeekId } from './dates';

export const SCHEMA_VERSION = 1;

const isoDate = z.string().refine(isISODate, 'Expected a YYYY-MM-DD date');
const weekId = z.string().refine(isWeekId, 'Expected an ISO week id such as 2026-W50');

/** An array that keeps its valid items and silently drops the rest. */
function lenientArray<T extends z.ZodType>(item: T) {
  return z
    .array(z.unknown())
    .catch([])
    .transform((items) =>
      items.flatMap((raw) => {
        const parsed = item.safeParse(raw);
        return parsed.success ? [parsed.data as z.output<T>] : [];
      }),
    );
}

export const entryTypes = ['task', 'note', 'decision', 'reference'] as const;
export type EntryType = (typeof entryTypes)[number];

/** Only https links are ever kept, so nothing stored in a repository can turn into a script link. */
const link = z.string().refine((value) => /^https:\/\/\S+$/i.test(value), 'Expected an https link');
const optionalLink = link.optional().catch(undefined);
/** "Idea" was dropped as a type. Anything filed as one is read as a note. */
const withoutIdeas = (value: unknown) => (value === 'idea' ? 'note' : value);

/** An agent's short lower-case name, such as `claude` or `dot`. It is also how the agent signs its comments. */
const agentId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/);

const comment = z.object({
  id: z.string(),
  /** `you` is the person. Anything else is the name of the agent that wrote it: `claude`, `dot`, `muse`. */
  author: z.string().trim().min(1).max(40).catch('you'),
  text: z.string(),
  at: z.string(),
  editedAt: z.string().optional(),
  /** The voice note that led to this comment, when Claude wrote it. */
  captureId: z.string().optional(),
});
export type Comment = z.output<typeof comment>;

const task = z.object({
  id: z.string().min(1),
  title: z.string(),
  status: z.enum(['open', 'done', 'dropped']).catch('open'),
  /** The day it is planned for, or null while it sits in Unsorted. */
  day: isoDate.nullable().catch(null),
  order: z.number().catch(0),
  projectId: z.string().nullable().catch(null),
  createdAt: z.string().catch(''),
  completedAt: z.string().optional(),
  comments: lenientArray(comment).default([]),
  /** How many times it has been moved to another day or week. */
  moves: z.number().catch(0),
  recurringId: z.string().optional(),
  /** The date this occurrence of a recurring task was generated for. */
  occurrence: isoDate.optional(),
  /** A recurring occurrence that was never done and was replaced by the next one. */
  missed: z.boolean().optional(),
  captureId: z.string().optional(),
  /** The agent this task is handed to, by its id in config/agents.json. Absent means it is the person's own. */
  assignee: agentId.optional().catch(undefined),
  /** When the app handed the task over. Absent when an agent wrote the hand-off itself. */
  assignedAt: z.string().optional().catch(undefined),
});
export type Task = z.output<typeof task>;
export type TaskStatus = Task['status'];

const divider = z.object({
  id: z.string().min(1),
  /** The task this line sits directly above, in that task's day. */
  before: z.string(),
  /** An optional name for the tasks under the line. */
  label: z.string().optional().catch(undefined),
});
/** A line between two tasks that splits a day into chunks. It is not a task. See dividers.ts. */
export type Divider = z.output<typeof divider>;

export const weekDoc = z.object({
  week: weekId,
  tasks: lenientArray(task).default([]),
  dividers: lenientArray(divider).default([]),
  /** Recurring occurrences already created for this week, as `recurringId@date`, so they are never created twice. */
  generated: z.array(z.string()).catch([]).default([]),
});
export type WeekDoc = z.output<typeof weekDoc>;

const repeatEnd = z.discriminatedUnion('type', [
  z.object({ type: z.literal('never') }),
  z.object({ type: z.literal('on'), date: isoDate }),
  z.object({ type: z.literal('after'), count: z.number().int().min(1) }),
]);

export const repeatRule = z.object({
  every: z.number().int().min(1).max(999),
  unit: z.enum(['day', 'week', 'month', 'year']),
  /** Weekly rules only. Monday is 0. Empty means "the weekday it started on". */
  weekdays: z.array(z.number().int().min(0).max(6)).default([]),
  ends: repeatEnd.default({ type: 'never' }),
});
export type RepeatRule = z.output<typeof repeatRule>;

const recurring = z.object({
  id: z.string().min(1),
  title: z.string(),
  projectId: z.string().nullable().catch(null),
  rule: repeatRule,
  /** First occurrence. */
  start: isoDate,
  assignee: agentId.optional().catch(undefined),
  createdAt: z.string().catch(''),
});
export type Recurring = z.output<typeof recurring>;

const project = z.object({
  id: z.string().min(1),
  /** Matches the name of the person's project in Claude. */
  name: z.string().min(1),
  archived: z.boolean().optional(),
  /** Link to the project of the same name in Claude. */
  claudeUrl: optionalLink,
});
export type Project = z.output<typeof project>;

const entry = z.object({
  id: z.string().min(1),
  type: z.preprocess(withoutIdeas, z.enum(['note', 'decision', 'reference'])),
  text: z.string(),
  projectId: z.string().nullable().catch(null),
  createdAt: z.string().catch(''),
  captureId: z.string().optional(),
});
export type Entry = z.output<typeof entry>;

const inboxItem = z.object({
  id: z.string().min(1),
  type: z.preprocess(withoutIdeas, z.enum(entryTypes).catch('task')),
  text: z.string(),
  /** Claude's best guess. The person confirms or changes it. */
  projectId: z.string().nullable().catch(null),
  day: isoDate.nullable().catch(null),
  /** For tasks: the agent Claude thinks it is meant for, if the note named one. */
  assignee: agentId.optional().catch(undefined),
  captureId: z.string().optional(),
  createdAt: z.string().catch(''),
});
export type InboxItem = z.output<typeof inboxItem>;

const capture = z.object({
  id: z.string().min(1),
  at: z.string(),
  /** The voice note, word for word. */
  text: z.string(),
  source: z.enum(['claude', 'app']).catch('claude'),
  /** The Claude conversation it was said in, when Claude could tell. */
  conversationUrl: optionalLink,
});
export type Capture = z.output<typeof capture>;

const calendarConfig = z.object({
  id: z.string().min(1),
  name: z.string(),
  /** A private ICS link. It only ever lives in the person's own private repository. */
  url: z.string(),
});
export type CalendarConfig = z.output<typeof calendarConfig>;

const calendarEvent = z.object({
  id: z.string(),
  title: z.string(),
  /** A date for all-day events, otherwise an instant with offset. */
  start: z.string(),
  end: z.string().catch(''),
  allDay: z.boolean().catch(false),
  calendar: z.string().catch(''),
});
export type CalendarEvent = z.output<typeof calendarEvent>;

export const eventsDoc = z.object({
  syncedAt: z.string().nullable().catch(null),
  events: lenientArray(calendarEvent).default([]),
});
export type EventsDoc = z.output<typeof eventsDoc>;

export const metaDoc = z.object({
  schemaVersion: z.number().catch(SCHEMA_VERSION),
  createdAt: z.string().catch(''),
});
export type MetaDoc = z.output<typeof metaDoc>;

export const projectsDoc = lenientArray(project);
export const recurringDoc = lenientArray(recurring);
export const inboxDoc = lenientArray(inboxItem);
export const entriesDoc = lenientArray(entry);
export const capturesDoc = lenientArray(capture);

const claudeLink = z.object({
  id: z.string().min(1),
  kind: z.enum(['conversation', 'artifact']).catch('conversation'),
  title: z.string(),
  url: link,
  projectId: z.string().nullable().catch(null),
  createdAt: z.string().catch(''),
  captureId: z.string().optional(),
});
/** A conversation or artifact in Claude that belongs to a Claude Project. */
export type ClaudeLink = z.output<typeof claudeLink>;
export const linksDoc = lenientArray(claudeLink);
export const calendarsDoc = lenientArray(calendarConfig);

const agent = z.object({ id: agentId, name: z.string().min(1) });
/** An agent the person hands work to. */
export type Agent = z.output<typeof agent>;
export const agentsDoc = lenientArray(agent);
export const DEFAULT_AGENTS: Agent[] = [{ id: 'claude', name: 'Claude' }];
