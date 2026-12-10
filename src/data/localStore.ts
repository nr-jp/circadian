/**
 * Stores data in the browser only. Used for the sample-data mode and in tests.
 * It follows the same contract as the GitHub adapter, so it doubles as its reference implementation.
 */
import type { Docs } from '../domain/workspace';
import type { DocumentStore, Snapshot } from './store';

interface Saved {
  revision: number;
  docs: Record<string, string>;
}

type KeyValue = Pick<Storage, 'getItem' | 'setItem'>;

export function memoryStorage(): KeyValue {
  const values = new Map<string, string>();
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => void values.set(key, value) };
}

export class LocalStore implements DocumentStore {
  constructor(
    private readonly key: string,
    private readonly storage: KeyValue = localStorage,
  ) {}

  private load(): Saved {
    try {
      const saved = JSON.parse(this.storage.getItem(this.key) ?? 'null') as Saved | null;
      if (saved && typeof saved.revision === 'number' && saved.docs) return saved;
    } catch {
      // fall through to an empty store
    }
    return { revision: 0, docs: {} };
  }

  private pick(saved: Saved, paths: string[]): Docs {
    return Object.fromEntries(paths.map((path) => [path, saved.docs[path] ?? null]));
  }

  get isEmpty(): boolean {
    return this.load().revision === 0;
  }

  async read(paths: string[]): Promise<Snapshot> {
    const saved = this.load();
    return { revision: String(saved.revision), docs: this.pick(saved, paths) };
  }

  async transact(paths: string[], change: (docs: Docs) => Docs): Promise<Snapshot> {
    const saved = this.load();
    const before = this.pick(saved, paths);
    const changed = Object.entries(change({ ...before })).filter(([path, text]) => before[path] !== text);
    if (changed.length) {
      for (const [path, text] of changed) {
        if (text === null) delete saved.docs[path];
        else saved.docs[path] = text;
      }
      saved.revision += 1;
      this.storage.setItem(this.key, JSON.stringify(saved));
    }
    return { revision: String(saved.revision), docs: this.pick(saved, paths) };
  }

  async revision(): Promise<string> {
    return String(this.load().revision);
  }

  async list(prefix: string): Promise<string[]> {
    return Object.keys(this.load().docs)
      .filter((path) => path.startsWith(prefix))
      .sort();
  }
}
