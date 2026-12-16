import { describe, expect, it } from 'vitest';
import { apply, bucket, pathsFor, type Command } from './commands';
import { dayRows, weekView, wrapUpPlan } from './selectors';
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

/** A day as it is shown: task ids, with `|` or `|name` where a line shows. */
function shown(docs: Docs, day: string | null = WED, week = W50): string {
  const doc = new Workspace(docs).week(week);
  return dayRows(bucket(doc, day), doc.dividers)
    .map((row) => (row.kind === 'task' ? row.task.id : `|${row.divider.label ?? ''}`))
    .join(' ');
}
/** A day as it is stored, finished tasks in their place, with every line that is kept. */
function stored(docs: Docs, day: string | null = WED, week = W50): string {
  const doc = new Workspace(docs).week(week);
  const lines = new Map(doc.dividers.map((divider) => [divider.before, divider]));
  return bucket(doc, day)
    .map((task) => (lines.has(task.id) ? `|${lines.get(task.id)!.label ?? ''} ` : '') + task.id)
    .join(' ');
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

  it('lets a finished task sink to the bottom of the whole day', () => {
    const docs = run({}, ...five, line('x', 'c'), tick('a'), tick('c', 'done', '2026-12-09T11:00:00.000Z'));
    expect(shown(docs)).toBe('b | d e a c');
    // Nothing moved in the file. The line is where it was.
    expect(stored(docs)).toBe('a b | c d e');
  });

  it('shows only while something is still to do on both sides of it', () => {
    const docs = run({}, ...five, line('x', 'c', 'After lunch'), line('y', 'e'));
    expect(shown(docs)).toBe('a b |After lunch c d | e');
    // The middle chunk is finished: one line is enough between what is left, the one above e.
    const middle = run(docs, tick('c'), tick('d'));
    expect(shown(middle)).toBe('a b | e c d');
    // The first chunk is finished: nothing is left above the next line.
    expect(shown(run(docs, tick('a'), tick('b')))).toBe('c d | e a b');
    // Everything is finished: a plain list.
    expect(shown(run(middle, tick('a'), tick('b'), tick('e')))).toBe('a b c d e');
    // Unticking brings the task back to its chunk, and its line with it.
    expect(shown(run(middle, tick('d', 'open')))).toBe('a b |After lunch d | e c');
    expect(stored(middle)).toBe('a b |After lunch c d | e');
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
      // What stays behind keeps its line between what is left. Both are finished, so it does not show.
      expect(stored(docs)).toBe('a |After lunch d');
      expect(shown(docs)).toBe('a d');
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

  it('can be dragged to another gap, in its day or another', () => {
    const docs = run({}, ...five, line('x', 'c', 'After lunch'), tick('a'));
    expect(shown(docs)).toBe('b |After lunch c d e a');
    const moved = run(docs, { type: 'divider.move', week: W50, id: 'x', before: 'e' });
    expect(shown(moved)).toBe('b c d |After lunch e a');
    expect(stored(moved)).toBe('a b c d |After lunch e');
    // Not onto a task that already has a line.
    const two = run(moved, line('y', 'c'));
    expect(stored(run(two, { type: 'divider.move', week: W50, id: 'x', before: 'c' }))).toBe(
      'a b | c d |After lunch e',
    );
    // To another day, name and all. A spot at the top of a day divides nothing, so the line goes.
    const other = run(moved, add('t', THU), add('u', THU));
    const across = run(other, { type: 'divider.move', week: W50, id: 'x', before: 'u' });
    expect(stored(across, THU)).toBe('t |After lunch u');
    expect(stored(across)).toBe('a b c d e');
    expect(stored(run(other, { type: 'divider.move', week: W50, id: 'x', before: 't' }), THU)).toBe('t u');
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
