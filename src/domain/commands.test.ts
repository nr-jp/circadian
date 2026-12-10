import { describe, expect, it } from 'vitest';
import { apply, bucket, pathsFor, type Command } from './commands';
import {
  agentsInUse,
  byOwner,
  captureOutcomes,
  handOffState,
  lastReport,
  weekView,
  wrapUpPlan,
} from './selectors';
import { Workspace, type Docs } from './workspace';

const W50 = '2026-W50';
const W51 = '2026-W51';
const at = '2026-12-09T10:00:00.000Z';

/** Applies commands the way storage does: each on a fresh workspace built from the saved files. */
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

const add = (id: string, day: string | null, week = W50): Command => ({
  type: 'task.add',
  week,
  id,
  title: `Task ${id}`,
  day,
  projectId: null,
  at,
});

describe('tasks', () => {
  it('adds tasks in order and ignores a repeat of the same command', () => {
    const docs = run(
      {},
      add('a', '2026-12-09'),
      add('b', '2026-12-09'),
      add('a', '2026-12-09'),
      add('c', null),
    );
    const view = weekView(new Workspace(docs), W50);
    expect(view.days[2]!.tasks.map((t) => t.id)).toEqual(['a', 'b']);
    expect(view.unsorted.map((t) => t.id)).toEqual(['c']);
  });

  it('reorders within a day and moves between days', () => {
    let docs = run({}, add('a', '2026-12-09'), add('b', '2026-12-09'), add('c', '2026-12-09'));
    docs = run(docs, { type: 'task.move', from: W50, to: W50, id: 'c', day: '2026-12-09', before: 'a' });
    expect(bucket(new Workspace(docs).week(W50), '2026-12-09').map((t) => t.id)).toEqual(['c', 'a', 'b']);
    docs = run(docs, { type: 'task.move', from: W50, to: W50, id: 'a', day: '2026-12-10' });
    const ws = new Workspace(docs);
    expect(bucket(ws.week(W50), '2026-12-10').map((t) => t.id)).toEqual(['a']);
    expect(ws.week(W50).tasks.find((t) => t.id === 'a')!.moves).toBe(1);
    expect(ws.week(W50).tasks.find((t) => t.id === 'c')!.moves).toBe(0);
  });

  it('moves a task to another week', () => {
    const docs = run({}, add('a', '2026-12-09'), {
      type: 'task.move',
      from: W50,
      to: W51,
      id: 'a',
      day: null,
    });
    const ws = new Workspace(docs);
    expect(ws.week(W50).tasks).toHaveLength(0);
    expect(weekView(ws, W51).unsorted.map((t) => t.id)).toEqual(['a']);
  });

  it('tracks progress per day', () => {
    const docs = run({}, add('a', '2026-12-09'), add('b', '2026-12-09'), {
      type: 'task.status',
      week: W50,
      id: 'a',
      status: 'done',
      at,
    });
    expect(weekView(new Workspace(docs), W50).days[2]!.progress).toBe(0.5);
  });
});

describe('recurring tasks', () => {
  const weekly: Command = {
    type: 'task.repeat',
    week: W50,
    id: 'a',
    recurringId: 'r1',
    rule: { every: 1, unit: 'week', weekdays: [], ends: { type: 'never' } },
    today: '2026-12-09',
    at,
  };

  it('creates the next occurrence on its own day, once', () => {
    let docs = run({}, add('a', '2026-12-10'), weekly);
    docs = run(docs, { type: 'week.materialize', week: W51 }, { type: 'week.materialize', week: W51 });
    const thursday = weekView(new Workspace(docs), W51).days[3]!;
    expect(thursday.tasks).toHaveLength(1);
    expect(thursday.tasks[0]!.title).toBe('Task a');
  });

  it('does not bring back an occurrence that was moved away or dropped', () => {
    let docs = run({}, add('a', '2026-12-10'), weekly, { type: 'week.materialize', week: W51 });
    const id = new Workspace(docs).week(W51).tasks[0]!.id;
    docs = run(
      docs,
      { type: 'task.move', from: W51, to: '2026-W52', id, day: null },
      { type: 'week.materialize', week: W51 },
    );
    expect(new Workspace(docs).week(W51).tasks).toHaveLength(0);
  });

  it('stops repeating when the rule is removed', () => {
    const docs = run(
      {},
      add('a', '2026-12-10'),
      weekly,
      { ...weekly, rule: null },
      { type: 'week.materialize', week: W51 },
    );
    const ws = new Workspace(docs);
    expect(ws.recurring).toHaveLength(0);
    expect(ws.week(W51).tasks).toHaveLength(0);
  });
});

describe('week wrap-up', () => {
  const setup = () =>
    run(
      {},
      add('a', '2026-12-09'),
      add('b', '2026-12-10'),
      add('c', null),
      add('d', '2026-12-08'),
      { type: 'task.status', week: W50, id: 'd', status: 'done', at },
      add('r', '2026-12-11'),
      {
        type: 'task.repeat',
        week: W50,
        id: 'r',
        recurringId: 'r1',
        rule: { every: 1, unit: 'week', weekdays: [], ends: { type: 'never' } },
        today: '2026-12-09',
        at,
      },
    );

  it('plans one-off and recurring tasks separately', () => {
    const plan = wrapUpPlan(new Workspace(setup()), W50);
    expect(plan.moving.map((t) => t.id)).toEqual(['a', 'b', 'c']);
    expect(plan.recurring.map((r) => [r.task.id, r.label, r.next])).toEqual([['r', 'Weekly', '2026-12-18']]);
  });

  it('moves chosen tasks to Unsorted and puts recurring ones on their own day', () => {
    const docs = run(setup(), { type: 'week.wrapUp', from: W50, to: W51, ids: ['a', 'c'], mode: 'unsorted' });
    const ws = new Workspace(docs);
    const next = weekView(ws, W51);
    expect(next.unsorted.map((t) => t.id)).toEqual(['a', 'c']);
    expect(next.days[4]!.tasks.map((t) => t.title)).toEqual(['Task r']);
    const left = ws.week(W50).tasks;
    expect(left.find((t) => t.id === 'b')!.status).toBe('open'); // not chosen, stays behind
    expect(left.find((t) => t.id === 'r')).toMatchObject({ status: 'dropped', missed: true });
  });

  it('can keep each task on its weekday', () => {
    const docs = run(setup(), {
      type: 'week.wrapUp',
      from: W50,
      to: W51,
      ids: ['a', 'b', 'c'],
      mode: 'sameDays',
    });
    const next = weekView(new Workspace(docs), W51);
    expect(next.days[2]!.tasks.map((t) => t.id)).toEqual(['a']);
    expect(next.days[3]!.tasks.map((t) => t.id)).toEqual(['b']);
    expect(next.unsorted.map((t) => t.id)).toEqual(['c']);
  });
});

describe('inbox', () => {
  const inbox = JSON.stringify([
    {
      id: 'i1',
      type: 'task',
      text: 'Chase the SOW',
      projectId: 'work',
      day: '2026-12-10',
      captureId: 'c1',
      createdAt: at,
    },
    {
      id: 'i2',
      type: 'idea',
      text: 'Let people skip the tour',
      projectId: 'bloom',
      day: null,
      createdAt: at,
    },
    { broken: true },
  ]);

  it('drops unreadable items instead of failing, and reads old ideas as notes', () => {
    const read = new Workspace({ 'inbox.json': inbox }).inbox;
    expect(read.map((i) => [i.id, i.type])).toEqual([
      ['i1', 'task'],
      ['i2', 'note'],
    ]);
  });

  it('turns a confirmed task into a task and anything else into an entry', () => {
    const docs = run(
      { 'inbox.json': inbox },
      {
        type: 'inbox.confirm',
        id: 'i1',
        itemType: 'task',
        projectId: 'work',
        day: '2026-12-10',
        week: W50,
        newId: 't1',
        at,
      },
      {
        type: 'inbox.confirm',
        id: 'i2',
        itemType: 'note',
        projectId: 'family',
        day: null,
        week: W50,
        newId: 'e1',
        at,
      },
      {
        type: 'inbox.confirm',
        id: 'i1',
        itemType: 'task',
        projectId: 'work',
        day: '2026-12-10',
        week: W50,
        newId: 't1',
        at,
      },
    );
    const ws = new Workspace(docs);
    expect(ws.inbox).toHaveLength(0);
    expect(weekView(ws, W50).days[3]!.tasks).toMatchObject([
      { id: 't1', title: 'Chase the SOW', captureId: 'c1' },
    ]);
    expect(ws.entries).toMatchObject([{ id: 'e1', type: 'note', projectId: 'family' }]);
  });
});

describe('comments', () => {
  const said = (id: string, text: string): Command => ({
    type: 'task.comment',
    week: W50,
    id: 'a',
    comment: { id, author: 'you', text, at },
  });

  it('can be edited and deleted', () => {
    const docs = run(
      {},
      add('a', '2026-12-09'),
      said('c1', 'First'),
      said('c2', 'Second'),
      { type: 'task.commentEdit', week: W50, id: 'a', commentId: 'c1', text: ' First, fixed ', at: 'later' },
      { type: 'task.commentDelete', week: W50, id: 'a', commentId: 'c2' },
      { type: 'task.commentDelete', week: W50, id: 'a', commentId: 'c2' },
    );
    expect(new Workspace(docs).week(W50).tasks[0]!.comments).toEqual([
      { id: 'c1', author: 'you', text: 'First, fixed', at, editedAt: 'later' },
    ]);
  });
});

describe('links to Claude', () => {
  const link = {
    id: 'l1',
    kind: 'artifact' as const,
    title: 'SOW summary',
    url: 'https://claude.ai/artifact/abc',
    projectId: 'work',
    createdAt: at,
  };

  it('are added once and can be removed', () => {
    let docs = run({}, { type: 'link.add', link }, { type: 'link.add', link: { ...link, id: 'l2' } });
    expect(new Workspace(docs).links.map((l) => l.id)).toEqual(['l1']);
    docs = run(docs, { type: 'link.remove', id: 'l1' });
    expect(new Workspace(docs).links).toEqual([]);
  });

  it('never keep anything but https links', () => {
    const stored = JSON.stringify([link, { ...link, id: 'bad', url: 'javascript:alert(1)' }]);
    expect(new Workspace({ 'links.json': stored }).links.map((l) => l.id)).toEqual(['l1']);
    const projects = JSON.stringify([{ id: 'work', name: 'Work', claudeUrl: 'javascript:alert(1)' }]);
    expect(new Workspace({ 'config/projects.json': projects }).projects).toEqual([
      { id: 'work', name: 'Work' },
    ]);
  });
});

describe('where a voice note ended up', () => {
  it('finds everything filed from it', () => {
    const docs = run(
      {
        'inbox.json': JSON.stringify([
          {
            id: 'i1',
            type: 'task',
            text: 'Chase the SOW',
            projectId: null,
            day: null,
            captureId: 'cap',
            createdAt: at,
          },
          {
            id: 'i2',
            type: 'note',
            text: 'Wren',
            projectId: null,
            day: null,
            captureId: 'cap',
            createdAt: at,
          },
          {
            id: 'i3',
            type: 'task',
            text: 'Still waiting',
            projectId: null,
            day: null,
            captureId: 'cap',
            createdAt: at,
          },
        ]),
        'links.json': JSON.stringify([
          {
            id: 'l1',
            kind: 'conversation',
            title: 'Chat',
            url: 'https://claude.ai/chat/x',
            projectId: null,
            captureId: 'cap',
          },
        ]),
      },
      add('a', '2026-12-09'),
      {
        type: 'task.comment',
        week: W50,
        id: 'a',
        comment: { id: 'c1', author: 'claude', text: 'Noted', at, captureId: 'cap' },
      },
      {
        type: 'inbox.confirm',
        id: 'i1',
        itemType: 'task',
        projectId: null,
        day: null,
        week: W50,
        newId: 't1',
        at,
      },
      {
        type: 'inbox.confirm',
        id: 'i2',
        itemType: 'note',
        projectId: null,
        day: null,
        week: W50,
        newId: 'e1',
        at,
      },
    );
    const kinds = captureOutcomes(new Workspace(docs), 'cap', [W50]).map((o) => o.kind);
    expect(kinds.sort()).toEqual(['comment', 'entry', 'link', 'pending', 'task']);
  });
});

describe('agents', () => {
  it('keeps the name an agent signs its comment with', () => {
    const week = JSON.stringify({
      week: W50,
      tasks: [
        {
          id: 'a',
          title: 'Research vendors',
          comments: [
            { id: 'c1', author: 'dot', text: 'Three options, summary attached.', at },
            { id: 'c2', author: '', text: 'Unsigned', at },
          ],
        },
      ],
    });
    const comments = new Workspace({ 'weeks/2026-W50.json': week }).week(W50).tasks[0]!.comments;
    expect(comments.map((c) => c.author)).toEqual(['dot', 'you']);
  });
});

describe('handing tasks to agents', () => {
  const weekly: Command = {
    type: 'task.repeat',
    week: W50,
    id: 'a',
    recurringId: 'r1',
    rule: { every: 1, unit: 'week', weekdays: [], ends: { type: 'never' } },
    today: '2026-12-09',
    at,
  };

  it('assigns a task and takes it back', () => {
    let docs = run({}, add('a', '2026-12-09'), { type: 'task.assign', week: W50, id: 'a', assignee: 'dot' });
    expect(new Workspace(docs).week(W50).tasks[0]!.assignee).toBe('dot');
    docs = run(docs, { type: 'task.assign', week: W50, id: 'a', assignee: null });
    expect(new Workspace(docs).week(W50).tasks[0]!.assignee).toBeUndefined();
  });

  it('keeps a recurring task with the same agent', () => {
    const docs = run(
      {},
      add('a', '2026-12-10'),
      weekly,
      { type: 'task.assign', week: W50, id: 'a', assignee: 'dot' },
      { type: 'week.materialize', week: W51 },
    );
    expect(new Workspace(docs).week(W51).tasks[0]!.assignee).toBe('dot');
  });

  it('hands a task off with a day and instructions in one step, and is safe to repeat', () => {
    const note = { id: 'n1', author: 'you', text: 'One page max.', at };
    const hand: Command = {
      type: 'task.handOff',
      week: W50,
      id: 'a',
      assignee: 'dot',
      day: '2026-12-11',
      note,
      at,
    };
    const docs = run({}, add('a', '2026-12-09'), add('b', '2026-12-11'), hand, hand);
    const task = new Workspace(docs).week(W50).tasks.find((t) => t.id === 'a')!;
    expect(task).toMatchObject({
      assignee: 'dot',
      assignedAt: at,
      day: '2026-12-11',
      moves: 1,
      comments: [note],
    });
    expect(bucket(new Workspace(docs).week(W50), '2026-12-11').map((t) => t.id)).toEqual(['b', 'a']);
  });

  it('hands off without instructions and keeps a recurring task with that agent', () => {
    const docs = run({}, add('a', '2026-12-10'), weekly, {
      type: 'task.handOff',
      week: W50,
      id: 'a',
      assignee: 'claude',
      day: '2026-12-10',
      at,
    });
    const ws = new Workspace(docs);
    expect(ws.week(W50).tasks[0]).toMatchObject({ assignee: 'claude', moves: 0, comments: [] });
    expect(ws.recurring[0]!.assignee).toBe('claude');
  });

  it('reads where a handed-off task stands from who spoke last', () => {
    const say = (id: string, author: string): Command => ({
      type: 'task.comment',
      week: W50,
      id: 'a',
      comment: { id, author, text: id, at },
    });
    const state = (docs: Docs) => handOffState(new Workspace(docs).week(W50).tasks[0]!);
    let docs = run({}, add('a', '2026-12-09'), { type: 'task.assign', week: W50, id: 'a', assignee: 'dot' });
    expect(state(docs)).toBe('new');
    docs = run(docs, say('m1', 'you'));
    expect(state(docs)).toBe('new');
    docs = run(docs, say('m2', 'dot'));
    expect(state(docs)).toBe('needsYou');
    docs = run(docs, say('m3', 'claude'));
    expect(state(docs)).toBe('needsYou');
    docs = run(docs, say('m4', 'you'));
    expect(state(docs)).toBe('working');
    docs = run(docs, { type: 'task.status', week: W50, id: 'a', status: 'done', at });
    expect(state(docs)).toBe('done');
  });

  it('ignores what an agent said before the task was handed to it', () => {
    const early = { id: 'm0', author: 'claude', text: 'Moved from your voice note.', at };
    const later = '2026-12-10T09:00:00.000Z';
    let docs = run(
      {},
      add('a', '2026-12-09'),
      { type: 'task.comment', week: W50, id: 'a', comment: early },
      { type: 'task.assign', week: W50, id: 'a', assignee: 'claude', at: later },
    );
    const task = () => new Workspace(docs).week(W50).tasks[0]!;
    expect(task().assignedAt).toBe(later);
    expect(handOffState(task())).toBe('new');
    expect(lastReport(task())).toBeUndefined();
    // Agents write times with their own offset; this one is an hour after the hand-off.
    const report = {
      id: 'm1',
      author: 'claude',
      text: 'Done. One thing to check.',
      at: '2026-12-10T05:00:00-05:00',
    };
    docs = run(docs, { type: 'task.comment', week: W50, id: 'a', comment: report });
    expect(handOffState(task())).toBe('needsYou');
    expect(lastReport(task())).toEqual(report);
    docs = run(docs, { type: 'task.assign', week: W50, id: 'a', assignee: null, at: later });
    expect(task().assignedAt).toBeUndefined();
  });

  it('splits a list by owner and knows when agents are in use', () => {
    const empty = run({}, add('a', '2026-12-09'), add('b', '2026-12-09'));
    expect(agentsInUse(new Workspace(empty), [W50])).toBe(false);
    const docs = run(empty, { type: 'task.assign', week: W50, id: 'b', assignee: 'claude' });
    const ws = new Workspace(docs);
    const split = byOwner(weekView(ws, W50).days[2]!.tasks);
    expect(split.mine.map((t) => t.id)).toEqual(['a']);
    expect(split.handed.map((t) => t.id)).toEqual(['b']);
    expect(agentsInUse(ws, [W50])).toBe(true);
    expect(agentsInUse(ws, [W51])).toBe(false);
    // An agent that is not on the list does not count.
    const stranger = run(empty, { type: 'task.assign', week: W50, id: 'b', assignee: 'ghost' });
    expect(agentsInUse(new Workspace(stranger), [W50])).toBe(false);
  });

  it('carries an assignee from a voice note through to the task', () => {
    const inbox = JSON.stringify([
      {
        id: 'i1',
        type: 'task',
        text: 'Research vendors',
        projectId: null,
        day: null,
        assignee: 'dot',
        createdAt: at,
      },
    ]);
    const docs = run(
      { 'inbox.json': inbox },
      {
        type: 'inbox.confirm',
        id: 'i1',
        itemType: 'task',
        projectId: null,
        day: null,
        assignee: 'dot',
        week: W50,
        newId: 't1',
        at,
      },
    );
    expect(new Workspace(docs).week(W50).tasks[0]).toMatchObject({
      title: 'Research vendors',
      assignee: 'dot',
    });
  });

  it('starts with Claude and ignores badly named agents', () => {
    expect(new Workspace({}).agents).toEqual([{ id: 'claude', name: 'Claude' }]);
    const stored = JSON.stringify([
      { id: 'dot', name: 'Dot' },
      { id: 'Not Valid', name: 'x' },
    ]);
    expect(new Workspace({ 'config/agents.json': stored }).agents).toEqual([{ id: 'dot', name: 'Dot' }]);
  });
});
