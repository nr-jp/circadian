import { describe, expect, it } from 'vitest';
import type { Command } from '../domain/commands';
import { weekView } from '../domain/selectors';
import { paths, Workspace } from '../domain/workspace';
import { LocalStore, memoryStorage } from '../data/localStore';
import { StoreError, type DocumentStore } from '../data/store';
import { Engine } from './engine';

const W50 = '2026-W50';
const add = (id: string): Command => ({
  type: 'task.add',
  week: W50,
  id,
  title: id,
  day: '2026-12-09',
  projectId: null,
  at: 'now',
});
const titles = (engine: Engine) =>
  weekView(engine.getSnapshot().view, W50).days[2]!.tasks.map((t) => t.title);

/** Wraps a store so the next `count` saves fail. */
function failing(store: DocumentStore, error: StoreError, count: number): DocumentStore {
  let left = count;
  return {
    read: (p) => store.read(p),
    revision: () => store.revision(),
    list: (p) => store.list(p),
    transact: (p, change, message) =>
      left-- > 0 ? Promise.reject(error) : store.transact(p, change, message),
  };
}

describe('Engine', () => {
  it('shows a change at once and saves it in the background', async () => {
    const store = new LocalStore('t', memoryStorage());
    const engine = new Engine(store);
    engine.dispatch(add('a'));
    engine.dispatch(add('b'));
    expect(titles(engine)).toEqual(['a', 'b']);
    expect(engine.getSnapshot().pending).toBeGreaterThan(0);
    await engine.settled();
    expect(engine.getSnapshot()).toMatchObject({ pending: 0, sync: 'idle' });
    const saved = await store.read([paths.week(W50)]);
    expect(new Workspace(saved.docs).week(W50).tasks.map((t) => t.id)).toEqual(['a', 'b']);
  });

  it('keeps changes while offline, across a reload, and saves them later', async () => {
    const storage = memoryStorage();
    const store = new LocalStore('t', memoryStorage());
    const offline = failing(store, new StoreError('network', 'offline'), 99);
    const first = new Engine(offline, { queueKey: 'q', storage, retryDelay: 100_000 });
    first.dispatch(add('a'));
    await first.settled();
    expect(first.getSnapshot()).toMatchObject({ pending: 1, sync: 'waiting' });
    first.dispose();

    const second = new Engine(store, { queueKey: 'q', storage });
    expect(titles(second)).toEqual(['a']);
    second.start();
    await second.settled();
    expect(second.getSnapshot().pending).toBe(0);
    expect((await store.read([paths.week(W50)])).docs[paths.week(W50)]).toContain('"a"');
  });

  it('drops a change that can never be saved and says why', async () => {
    const store = failing(new LocalStore('t', memoryStorage()), new StoreError('auth', 'Token expired'), 1);
    const engine = new Engine(store);
    engine.dispatch(add('a'));
    await engine.settled();
    expect(engine.getSnapshot()).toMatchObject({ pending: 0, sync: 'error', error: 'Token expired' });
    expect(titles(engine)).toEqual([]);
  });

  it('picks up changes made elsewhere', async () => {
    const store = new LocalStore('t', memoryStorage());
    const engine = new Engine(store);
    await engine.ensure([paths.week(W50)]);
    const claude = new Engine(store);
    claude.dispatch(add('from claude'));
    await claude.settled();
    expect(titles(engine)).toEqual([]);
    await engine.refresh();
    expect(titles(engine)).toEqual(['from claude']);
  });

  it('refreshes on request: saves what is in hand first, then picks up the rest', async () => {
    const store = new LocalStore('t', memoryStorage());
    const engine = new Engine(store);
    await engine.ensure([paths.week(W50)]);
    const claude = new Engine(store);
    claude.dispatch(add('from claude'));
    await claude.settled();
    engine.dispatch(add('mine'));
    // The background refresh steps aside while a change is being saved. The button does not.
    await engine.refresh();
    await engine.refreshNow();
    expect(titles(engine).sort()).toEqual(['from claude', 'mine']);
    expect(engine.getSnapshot().pending).toBe(0);
  });
});
