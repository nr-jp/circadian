import { describe, expect, it } from 'vitest';
import { apply, type Command } from './commands';
import { search } from './search';
import { doneLast, nextDay } from './selectors';
import { paths, Workspace, type Docs } from './workspace';

const at = '2026-12-10T12:00:00.000Z';
const W49 = '2026-W49';
const W50 = '2026-W50';

function run(docs: Docs, ...commands: Command[]): Docs {
  let current = { ...docs };
  for (const command of commands) {
    const ws = new Workspace(current);
    apply(ws, command);
    current = { ...current, ...ws.changes() };
  }
  return current;
}
const add = (week: typeof W49 | typeof W50, id: string, title: string, day: string | null): Command => ({
  type: 'task.add',
  week,
  id,
  title,
  day,
  projectId: id === 'b' ? 'bloom' : null,
  at,
});

const docs = run(
  {
    [paths.projects]: JSON.stringify([{ id: 'bloom', name: 'Bloom' }]),
    [paths.entries]: JSON.stringify([
      { id: 'e1', type: 'decision', text: 'Flights go through Glasgow', projectId: null, createdAt: at },
      { id: 'e2', type: 'note', text: 'Let people skip the tour', projectId: 'bloom', createdAt: at },
    ]),
  },
  add(W49, 'a', 'Book Glasgow flights', '2026-12-01'),
  { type: 'task.status', week: W49, id: 'a', status: 'done', at: '2026-12-02T09:00:00.000Z' },
  add(W49, 'd', 'Old flights idea', '2026-12-03'),
  { type: 'task.status', week: W49, id: 'd', status: 'dropped', at },
  add(W50, 'b', 'Write up the onboarding idea', '2026-12-11'),
  add(W50, 'c', 'Café with Wren', null),
  add(W50, 'f', 'Confirm flights for March', '2026-12-10'),
  {
    type: 'task.comment',
    week: W50,
    id: 'c',
    comment: { id: 'm1', author: 'you', text: 'She prefers the Glasgow place', at },
  },
);
const ws = new Workspace(docs);
const ids = (hits: { task: { id: string } }[]) => hits.map((hit) => hit.task.id);

describe('search', () => {
  it('finds open, finished and dropped tasks across weeks, and notes', () => {
    const found = search(ws, [W49, W50], 'flights');
    expect(ids(found.open)).toEqual(['f']);
    expect(ids(found.done)).toEqual(['a']);
    expect(ids(found.dropped)).toEqual(['d']);
    expect(found.entries.map((entry) => entry.id)).toEqual(['e1']);
    expect(found.total).toBe(4);
    expect(found.done[0]!.week).toBe(W49);
  });

  it('needs every word, in any order, and ignores case and accents', () => {
    expect(ids(search(ws, [W49, W50], 'GLASGOW book').done)).toEqual(['a']);
    expect(search(ws, [W49, W50], 'glasgow paris').total).toBe(0);
    expect(ids(search(ws, [W50], 'cafe').open)).toEqual(['c']);
  });

  it('looks in comments and Claude Project names too', () => {
    // "Glasgow" is only in the comment on task c.
    expect(ids(search(ws, [W50], 'glasgow').open)).toEqual(['c']);
    const bloom = search(ws, [W49, W50], 'bloom');
    expect(ids(bloom.open)).toEqual(['b']);
    expect(bloom.entries.map((entry) => entry.id)).toEqual(['e2']);
  });

  it('only looks in the weeks it is given, and finds nothing for an empty query', () => {
    expect(search(ws, [W50], 'book').total).toBe(0);
    expect(search(ws, [W49, W50], '   ').total).toBe(0);
  });

  it('lists what is still to do soonest first', () => {
    expect(ids(search(ws, [W49, W50], 'a').open)).toEqual(['f', 'b', 'c']);
  });
});

describe('done last', () => {
  const task = (id: string, status: 'open' | 'done', completedAt?: string) =>
    ({ id, status, ...(completedAt ? { completedAt } : {}) }) as Parameters<typeof doneLast>[0][number];
  const list = [
    task('a', 'done', '2026-12-10T15:00:00.000Z'),
    task('b', 'open'),
    // An hour before a, written with another offset, as an agent might.
    task('c', 'done', '2026-12-10T09:00:00-05:00'),
    task('d', 'open'),
  ];
  const order = (tasks: { id: string }[]) => tasks.map((t) => t.id).join('');

  it('keeps open tasks in their order and sinks finished ones, newest last', () => {
    expect(order(doneLast(list))).toBe('bdca');
  });
  it('leaves a task that was just ticked where it is until it is let go', () => {
    expect(order(doneLast(list, new Set(['a'])))).toBe('abdc');
  });
  it('does not change the list it was given', () => {
    doneLast(list);
    expect(order(list)).toBe('abcd');
  });
});

describe('next day', () => {
  const today = '2026-12-10'; // a Thursday
  it('moves a task one day on', () => {
    expect(nextDay({ day: '2026-12-10' }, W50, today)).toBe('2026-12-11');
    expect(nextDay({ day: '2026-12-11' }, W50, today)).toBe('2026-12-12');
  });
  it('crosses into the next week from Sunday', () => {
    expect(nextDay({ day: '2026-12-13' }, W50, today)).toBe('2026-12-14');
  });
  it('never lands on a day that has passed', () => {
    expect(nextDay({ day: '2026-12-07' }, W50, today)).toBe(today);
    expect(nextDay({ day: '2026-12-01' }, W49, today)).toBe(today);
  });
  it('sends a task with no day to today, or to Monday of a week still to come', () => {
    expect(nextDay({ day: null }, W50, today)).toBe(today);
    expect(nextDay({ day: null }, '2026-W51', today)).toBe('2026-12-14');
    expect(nextDay({ day: null }, W49, today)).toBe(today);
  });
});
