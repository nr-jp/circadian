import { describe, expect, it } from 'vitest';
import { apply, bucket, pathsFor, type Command } from './commands';
import { lineKey } from './dividers';
import { dayRows, rowKey, weekView, wrapUpPlan } from './selectors';
import { Workspace, type Docs } from './workspace';

const W50 = '2026-W50';
const W51 = '2026-W51';
const WED = '2026-12-09';
const THU = '2026-12-10';
const at = '2026-12-09T10:00:00.000Z';

function run(docs: Docs, ...commands: Command[]): Docs {
  let current = { ...docs };
  for (const command of commands) {
    const ws = new Workspace(current);
    apply(ws, command);
    const changes = ws.changes();
    for (const path of Object.keys(changes)) expect(pathsFor(command)).toContain(path);
    current = { ...current, ...changes };
  }
  return current;
}

const add = (id: string, day: string | null = WED): Command => ({
  type: 'task.add',
  week: W50,
  id,
  title: `Task ${id}`,
  day,
  projectId: null,
  at,
});
const line = (id: string, before: string, label?: string): Command => ({
  type: 'divider.add',
  week: W50,
  id,
  before,
  ...(label ? { label } : {}),
});
const move = (id: string, day: string | null, before?: string | null, under?: string): Command => ({
  type: 'task.move',
  from: W50,
  to: W50,
  id,
  day,
  before,
  ...(under ? { under } : {}),
});
const tick = (id: string, status: 'open' | 'done' | 'dropped' = 'done', when = at): Command => ({
  type: 'task.status',
  week: W50,
  id,
  status,
  at: when,
});

/** A day as it is shown: task ids, with `|` or `|name` where a line sits. */
function shown(docs: Docs, day: string | null = WED, week = W50): string {
  const doc = new Workspace(docs).week(week);
  return dayRows(bucket(doc, day), doc.dividers)
    .map((row) => (row.kind === 'task' ? row.task.id : `|${row.divider.label ?? ''}`))
    .join(' ');
}
/** The same day as row keys, for commands that carry what is on screen. */
function keys(docs: Docs, day: string | null = WED): string[] {
  const doc = new Workspace(docs).week(W50);
  return dayRows(bucket(doc, day), doc.dividers).map(rowKey);
}
const five = [add('a'), add('b'), add('c'), add('d'), add('e')];

describe('dividers', () => {
  it('puts a line above a task, with or without a name', () => {
    const docs = run({}, ...five, line('x', 'c', '  After   lunch '), line('y', 'e'));
    expect(shown(docs)).toBe('a b |After lunch c d | e');
  });

  it('is not a task: nothing counts it, searches it or wraps it up', () => {
    const docs = run({}, ...five, line('x', 'c'));
    const ws = new Workspace(docs);
    expect(weekView(ws, W50).days[2]).toMatchObject({ open: 5, done: 0 });
    expect(weekView(ws, W50).open).toBe(5);
    expect(ws.week(W50).tasks).toHaveLength(5);
    expect(wrapUpPlan(ws, W50).moving).toHaveLength(5);
  });

  it('never sits at the top of a day, and never twice above one task', () => {
    const docs = run({}, ...five, line('x', 'a'), line('y', 'c'), line('z', 'c'));
    expect(shown(docs)).toBe('a b | c d e');
    expect(new Workspace(docs).week(W50).dividers.map((d) => d.id)).toEqual(['y']);
  });

  it('names, clears a name and removes', () => {
    const named = run({}, ...five, line('x', 'c'), {
      type: 'divider.label',
      week: W50,
      id: 'x',
      label: 'Deep work',
    });
    expect(shown(named)).toBe('a b |Deep work c d e');
    const cleared = run(named, { type: 'divider.label', week: W50, id: 'x', label: ' ' });
    expect(shown(cleared)).toBe('a b | c d e');
    expect(shown(run(cleared, { type: 'divider.remove', week: W50, id: 'x' }))).toBe('a b c d e');
  });

  it('sinks a finished task to the bottom of its own chunk only', () => {
    const docs = run({}, ...five, line('x', 'c'), tick('a'), tick('c'));
    expect(shown(docs)).toBe('b a | d e c');
  });

  it('stays in place when the task under it is moved within the day', () => {
    const docs = run({}, ...five, line('x', 'c'));
    expect(shown(run(docs, move('c', WED, 'a')))).toBe('c a b | d e');
    expect(shown(run(docs, move('c', WED, null)))).toBe('a b | d e c');
  });

  it('stays in place when the task under it leaves the day, is dropped or goes to another week', () => {
    const docs = run({}, ...five, line('x', 'c'));
    expect(shown(run(docs, move('c', THU)))).toBe('a b | d e');
    expect(shown(run(docs, tick('c', 'dropped')))).toBe('a b | d e');
    const away = run(docs, { type: 'task.move', from: W50, to: W51, id: 'c', day: null });
    expect(shown(away)).toBe('a b | d e');
    expect(new Workspace(away).week(W51).dividers).toEqual([]);
  });

  it('goes when nothing is left on one side of it', () => {
    const docs = run({}, ...five, line('x', 'c'), line('y', 'e'));
    // The last chunk empties.
    expect(shown(run(docs, move('e', THU)))).toBe('a b | c d');
    // The first chunk empties.
    expect(shown(run(docs, move('a', THU), move('b', THU)))).toBe('c d | e');
    // A middle chunk empties: one line is enough between what is left.
    expect(shown(run(docs, move('c', THU), move('d', THU)))).toBe('a b | e');
  });

  it('follows a change of day made any other way', () => {
    const docs = run({}, ...five, line('x', 'c'), {
      type: 'task.handOff',
      week: W50,
      id: 'c',
      assignee: 'claude',
      day: THU,
      at,
    });
    expect(shown(docs)).toBe('a b | d e');
    expect(shown(docs, THU)).toBe('c');
  });

  describe('in a week wrap-up', () => {
    const WED2 = '2026-12-16';
    const wrap = (ids: string[], mode: 'sameDays' | 'unsorted' = 'sameDays'): Command => ({
      type: 'week.wrapUp',
      from: W50,
      to: W51,
      ids,
      mode,
    });

    it('goes along with the tasks on each side of it, name and all', () => {
      const docs = run(
        {},
        ...five,
        line('x', 'c', 'After lunch'),
        tick('a'),
        tick('d'),
        wrap(['b', 'c', 'e']),
      );
      expect(shown(docs, WED2, W51)).toBe('b |After lunch c e');
      // What stays behind keeps its line between what is left.
      expect(shown(docs)).toBe('a |After lunch d');
    });

    it('keeps the name of a chunk whose earlier tasks did not move, when there is something above it', () => {
      const start = run({}, ...five, line('x', 'c', 'After lunch'), tick('a'), tick('b'));
      // Nothing above in the new week: a line at the top of a day would divide nothing.
      expect(shown(run(start, wrap(['c', 'd', 'e'])), WED2, W51)).toBe('c d e');
      const busy = run(
        start,
        { type: 'task.add', week: W51, id: 'z', title: 'Task z', day: WED2, projectId: null, at },
        wrap(['c', 'd', 'e']),
      );
      expect(shown(busy, WED2, W51)).toBe('z |After lunch c d e');
    });

    it('leaves a line behind with tasks that were not picked', () => {
      const docs = run({}, ...five, line('x', 'c'), wrap(['a', 'b']));
      expect(shown(docs, WED2, W51)).toBe('a b');
      expect(shown(docs)).toBe('c d e');
      const split = run({}, ...five, line('x', 'c'), wrap(['a', 'e']));
      expect(shown(split, WED2, W51)).toBe('a | e');
      expect(shown(split)).toBe('b | c d');
    });

    it('lands in Unsorted day by day, and keeps the next day out from under one of your lines', () => {
      const docs = run(
        {},
        add('a'),
        add('b'),
        add('t', THU),
        add('u', THU),
        add('n', null),
        line('x', 'b', 'Late'),
      );
      const moved = run(docs, wrap(['a', 'b', 't', 'u', 'n'], 'unsorted'));
      expect(shown(moved, null, W51)).toBe('a |Late b | t u n');
      // With no lines anywhere, nothing is added.
      const plain = run(
        {},
        add('a'),
        add('b'),
        add('t', THU),
        add('n', null),
        wrap(['a', 'b', 't', 'n'], 'unsorted'),
      );
      expect(shown(plain, null, W51)).toBe('a b t n');
      expect(new Workspace(plain).week(W51).dividers).toEqual([]);
    });

    it('gives the same result when the same wrap-up is applied again', () => {
      const once = run({}, ...five, line('x', 'c'), wrap(['b', 'c', 'e']));
      const twice = run(once, wrap(['b', 'c', 'e']));
      expect(twice).toEqual(once);
    });
  });

  it('takes a task dropped directly under it, or directly above it', () => {
    const docs = run({}, ...five, line('x', 'c'), add('t', THU));
    // Under the line: the task becomes the first of the chunk.
    expect(shown(run(docs, move('t', WED, 'c', 'x')))).toBe('a b | t c d e');
    // Above the line: the task ends the chunk before it.
    expect(shown(run(docs, move('t', WED, 'c')))).toBe('a b t | c d e');
    expect(shown(run(docs, move('e', WED, 'c', 'x')))).toBe('a b | e c d');
  });

  it('can be dragged to another gap in its day, keeping what is on screen on each side', () => {
    const docs = run({}, ...five, line('x', 'c'), tick('a'));
    expect(shown(docs)).toBe('b a | c d e');
    // Dragged down to sit between d and e.
    const rows = ['b', 'a', 'c', 'd', lineKey('x'), 'e'];
    const moved = run(docs, { type: 'divider.move', week: W50, id: 'x', before: 'e', rows });
    expect(shown(moved)).toBe('b c d a | e');
    // Not onto another day, and not onto a task that already has a line.
    const other = run(moved, add('t', THU), add('u', THU), {
      type: 'divider.move',
      week: W50,
      id: 'x',
      before: 'u',
    });
    expect(shown(other)).toBe('b c d a | e');
  });

  it('is added where it is seen, even when finished tasks have sunk', () => {
    const docs = run({}, ...five, tick('a'));
    expect(shown(docs)).toBe('b c d e a');
    // A line between e and the finished a, which is stored first.
    const rows = [...keys(docs).slice(0, 4), lineKey('x'), 'a'];
    const added = run(docs, { type: 'divider.add', week: W50, id: 'x', before: 'a', rows });
    expect(shown(added)).toBe('b c d e | a');
    // Other lines in the day keep their place when one is added.
    const second = run(added, {
      type: 'divider.add',
      week: W50,
      id: 'y',
      before: 'd',
      rows: ['b', 'c', lineKey('y'), 'd', 'e', lineKey('x'), 'a'],
    });
    expect(shown(second)).toBe('b c | d e | a');
  });

  it('survives a file written by something that does not know about lines', () => {
    const docs = run({}, ...five, line('x', 'c'));
    const path = `weeks/${W50}.json`;
    const raw = JSON.parse(docs[path]!);
    raw.dividers.push({ id: 'ghost', before: 'nowhere' }, { nonsense: true });
    const mended = run({ ...docs, [path]: JSON.stringify(raw) }, tick('b'));
    expect(new Workspace(mended).week(W50).dividers.map((d) => d.id)).toEqual(['x']);
    delete raw.dividers;
    expect(shown({ [path]: JSON.stringify(raw) })).toBe('a b c d e');
  });
});
