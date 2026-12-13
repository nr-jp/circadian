/**
 * A typed view over the JSON files in a data repository.
 *
 * Storage adapters only know about paths and text. The workspace turns that text into validated domain
 * objects, and back again, and remembers which files were touched so a change can be saved as one commit.
 */
import type { z } from 'zod';
import type { WeekId } from './dates';
import { settle } from './dividers';
import {
  agentsDoc,
  calendarsDoc,
  DEFAULT_AGENTS,
  capturesDoc,
  entriesDoc,
  eventsDoc,
  inboxDoc,
  linksDoc,
  metaDoc,
  projectsDoc,
  recurringDoc,
  weekDoc,
  type Agent,
  type CalendarConfig,
  type ClaudeLink,
  type Capture,
  type Entry,
  type EventsDoc,
  type InboxItem,
  type MetaDoc,
  type Project,
  type Recurring,
  type WeekDoc,
} from './schema';

/** File contents by path. `null` means the file does not exist. */
export type Docs = Record<string, string | null>;

export const paths = {
  meta: 'circadian.json',
  projects: 'config/projects.json',
  calendars: 'config/calendars.json',
  agents: 'config/agents.json',
  recurring: 'recurring.json',
  inbox: 'inbox.json',
  entries: 'entries.json',
  links: 'links.json',
  events: 'calendar/events.json',
  week: (week: WeekId) => `weeks/${week}.json`,
  /** Voice notes, word for word, one file per month (`2026-12`). */
  captures: (month: string) => `captures/${month}.json`,
} as const;

export const serialize = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

export class Workspace {
  private readonly parsed = new Map<string, unknown>();
  private readonly dirty = new Map<string, string | null>();

  constructor(private readonly docs: Docs = {}) {}

  /** Whether the file exists, counting unsaved changes. */
  exists(path: string): boolean {
    return (this.dirty.has(path) ? this.dirty.get(path) : this.docs[path]) != null;
  }

  text(path: string): string | null {
    return (this.dirty.has(path) ? this.dirty.get(path) : this.docs[path]) ?? null;
  }

  writeText(path: string, text: string | null): void {
    this.parsed.delete(path);
    this.dirty.set(path, text);
  }

  private read<S extends z.ZodType>(path: string, schema: S, empty: () => z.output<S>): z.output<S> {
    if (this.parsed.has(path)) return this.parsed.get(path) as z.output<S>;
    let value = empty();
    const text = this.text(path);
    if (text != null) {
      try {
        const result = schema.safeParse(JSON.parse(text));
        if (result.success) value = result.data as z.output<S>;
      } catch {
        // Not JSON. Treat it as empty; the next save rewrites the file in a valid shape.
      }
    }
    this.parsed.set(path, value);
    return value;
  }

  private write(path: string, value: unknown): void {
    this.parsed.set(path, value);
    this.dirty.set(path, serialize(value));
  }

  week(week: WeekId): WeekDoc {
    const doc = this.read(paths.week(week), weekDoc, () => ({
      week,
      tasks: [],
      dividers: [],
      generated: [],
    }));
    doc.week = week;
    return doc;
  }
  saveWeek(doc: WeekDoc): void {
    const path = paths.week(doc.week);
    // Lines between tasks follow the tasks. Whatever a change did, they are put right before it is saved.
    if (doc.dividers.length) settle(doc, this.stored(path));
    this.write(path, doc);
  }

  /** The week as it stands in its file, before the change being made now. */
  private stored(path: string): WeekDoc | undefined {
    try {
      const result = weekDoc.safeParse(JSON.parse(this.text(path) ?? ''));
      return result.success ? result.data : undefined;
    } catch {
      return undefined;
    }
  }

  get meta(): MetaDoc | null {
    return this.exists(paths.meta)
      ? this.read(paths.meta, metaDoc, () => ({ schemaVersion: 1, createdAt: '' }))
      : null;
  }
  saveMeta(meta: MetaDoc): void {
    this.write(paths.meta, meta);
  }

  get projects(): Project[] {
    return this.read(paths.projects, projectsDoc, () => []);
  }
  saveProjects(projects: Project[]): void {
    this.write(paths.projects, projects);
  }

  get calendars(): CalendarConfig[] {
    return this.read(paths.calendars, calendarsDoc, () => []);
  }
  saveCalendars(calendars: CalendarConfig[]): void {
    this.write(paths.calendars, calendars);
  }

  /** The agents work can be handed to. Claude is there from the start. */
  get agents(): Agent[] {
    return this.exists(paths.agents)
      ? this.read(paths.agents, agentsDoc, () => [])
      : DEFAULT_AGENTS.map((agent) => ({ ...agent }));
  }
  saveAgents(agents: Agent[]): void {
    this.write(paths.agents, agents);
  }

  get recurring(): Recurring[] {
    return this.read(paths.recurring, recurringDoc, () => []);
  }
  saveRecurring(recurring: Recurring[]): void {
    this.write(paths.recurring, recurring);
  }

  get inbox(): InboxItem[] {
    return this.read(paths.inbox, inboxDoc, () => []);
  }
  saveInbox(inbox: InboxItem[]): void {
    this.write(paths.inbox, inbox);
  }

  get entries(): Entry[] {
    return this.read(paths.entries, entriesDoc, () => []);
  }
  saveEntries(entries: Entry[]): void {
    this.write(paths.entries, entries);
  }

  get links(): ClaudeLink[] {
    return this.read(paths.links, linksDoc, () => []);
  }
  saveLinks(links: ClaudeLink[]): void {
    this.write(paths.links, links);
  }

  get events(): EventsDoc {
    return this.read(paths.events, eventsDoc, () => ({ syncedAt: null, events: [] }));
  }

  captures(month: string): Capture[] {
    return this.read(paths.captures(month), capturesDoc, () => []);
  }

  /** The files changed since this workspace was created. */
  changes(): Docs {
    return Object.fromEntries(this.dirty);
  }
}
