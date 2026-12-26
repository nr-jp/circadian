/**
 * Keeps the screen and the store in step.
 *
 * A change shows on screen immediately, is queued, and is saved in the background, one at a time and in
 * order. The queue survives a reload, so nothing typed offline is lost. What the screens see is always
 * "the last saved files, plus everything still waiting to be saved".
 */
import { apply, describe, pathsFor, type Command } from '../domain/commands';
import { Workspace, type Docs } from '../domain/workspace';
import { isTransient, messageOf, type DocumentStore } from '../data/store';

export type SyncState = 'idle' | 'saving' | 'waiting' | 'error';

export interface EngineSnapshot {
  /** The data as the person should see it right now. */
  view: Workspace;
  sync: SyncState;
  /** Changes not yet saved. */
  pending: number;
  /** The last problem that needs the person's attention, if any. */
  error: string | null;
  loaded: ReadonlySet<string>;
}

interface Options {
  /** Where to keep the queue of unsaved changes between visits. */
  queueKey?: string;
  storage?: Pick<Storage, 'getItem' | 'setItem'>;
  /** Milliseconds to wait before retrying after a failed save. Doubles each time, up to a minute. */
  retryDelay?: number;
}

export class Engine {
  private base: Docs = {};
  private readonly loaded = new Set<string>();
  private readonly loading = new Map<string, Promise<void>>();
  private queue: Command[] = [];
  private readonly listeners = new Set<() => void>();
  private sync: SyncState = 'idle';
  private error: string | null = null;
  private flushing = false;
  private failures = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private lastRevision: string | null = null;
  private snapshot: EngineSnapshot;

  constructor(
    private readonly store: DocumentStore,
    private readonly options: Options = {},
  ) {
    this.queue = this.restoreQueue();
    this.snapshot = this.build();
  }

  /** Begins saving anything left in the queue from a previous visit. */
  start(): void {
    if (this.queue.length) void this.flush();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): EngineSnapshot => this.snapshot;

  /** Makes sure these files have been read at least once. */
  async ensure(paths: string[]): Promise<void> {
    const missing = paths.filter((path) => !this.loaded.has(path) && !this.loading.has(path));
    if (missing.length) {
      const request = this.store
        .read(missing)
        .then((snapshot) => {
          Object.assign(this.base, snapshot.docs);
          for (const path of missing) this.loaded.add(path);
          this.lastRevision ??= snapshot.revision;
          this.emit();
        })
        .finally(() => {
          for (const path of missing) this.loading.delete(path);
        });
      for (const path of missing) this.loading.set(path, request);
    }
    await Promise.all(paths.map((path) => this.loading.get(path)));
  }

  /** Applies a change on screen now and saves it in the background. */
  dispatch(command: Command): void {
    this.queue.push(command);
    this.persistQueue();
    this.emit();
    void this.flush();
  }

  /** Picks up changes made elsewhere, for example by Claude. Skipped quietly while a change is being saved. */
  async refresh(): Promise<void> {
    if (this.flushing || this.queue.length) return;
    await this.pull();
  }

  /**
   * Picks up changes made elsewhere because the person asked for it now. It first lets anything being
   * saved finish. It fails, and says so, when the data cannot be reached or changes are still waiting
   * to go out, so the button that asked can tell the person.
   */
  async refreshNow(): Promise<void> {
    await this.settled();
    if (this.queue.length) throw new Error('Changes are waiting to be saved.');
    await this.pull();
  }

  private async pull(): Promise<void> {
    if (!this.loaded.size) return;
    const revision = await this.store.revision();
    if (revision === this.lastRevision) return;
    const snapshot = await this.store.read([...this.loaded]);
    if (this.queue.length) return; // a change came in while reading; its save will bring us up to date
    Object.assign(this.base, snapshot.docs);
    this.lastRevision = snapshot.revision;
    this.emit();
  }

  /** Tries again now instead of waiting for the next retry. */
  retry(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    void this.flush();
  }

  dismissError(): void {
    this.error = null;
    if (this.sync === 'error') this.sync = 'idle';
    this.emit();
  }

  /** Resolves when everything queued has been saved or given up on. For tests and sign-out. */
  async settled(): Promise<void> {
    while (this.flushing || (this.queue.length && this.sync !== 'waiting'))
      await new Promise((r) => setTimeout(r, 5));
  }

  /** Stops background retries. The engine can be started again. */
  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private async flush(): Promise<void> {
    if (this.flushing) return;
    this.flushing = true;
    try {
      while (this.queue.length) {
        const command = this.queue[0]!;
        this.sync = 'saving';
        this.emit();
        try {
          const paths = pathsFor(command);
          const saved = await this.store.transact(
            paths,
            (docs) => {
              const ws = new Workspace(docs);
              apply(ws, command);
              return ws.changes();
            },
            describe(command),
          );
          Object.assign(this.base, saved.docs);
          for (const path of paths) this.loaded.add(path);
          this.lastRevision = saved.revision;
          this.failures = 0;
        } catch (error) {
          if (isTransient(error)) {
            this.failures += 1;
            this.sync = 'waiting';
            const delay = Math.min((this.options.retryDelay ?? 2000) * 2 ** (this.failures - 1), 60_000);
            this.timer = setTimeout(() => void this.flush(), delay);
            this.emit();
            return;
          }
          // Not something waiting will fix. Drop the change, say so, and show what is really saved.
          this.error = messageOf(error);
          this.queue.shift();
          this.persistQueue();
          this.sync = 'error';
          this.emit();
          continue;
        }
        this.queue.shift();
        this.persistQueue();
      }
      if (this.sync !== 'error') this.sync = 'idle';
      this.emit();
    } finally {
      this.flushing = false;
    }
  }

  private build(): EngineSnapshot {
    const view = new Workspace({ ...this.base });
    for (const command of this.queue) {
      try {
        apply(view, command);
      } catch {
        // A queued change that no longer makes sense is skipped here and reported when it fails to save.
      }
    }
    return {
      view,
      sync: this.sync,
      pending: this.queue.length,
      error: this.error,
      loaded: new Set(this.loaded),
    };
  }

  private emit(): void {
    this.snapshot = this.build();
    for (const listener of this.listeners) listener();
  }

  private restoreQueue(): Command[] {
    const { queueKey, storage } = this.options;
    if (!queueKey || !storage) return [];
    try {
      const saved = JSON.parse(storage.getItem(queueKey) ?? '[]') as unknown;
      return Array.isArray(saved) ? (saved as Command[]) : [];
    } catch {
      return [];
    }
  }

  private persistQueue(): void {
    const { queueKey, storage } = this.options;
    if (queueKey && storage) storage.setItem(queueKey, JSON.stringify(this.queue));
  }
}
