import { describe, expect, it } from 'vitest';
import { apply, type Command } from '../domain/commands';
import { movedRule } from '../domain/recurrence';
import type { RepeatRule } from '../domain/schema';
import { weekView } from '../domain/selectors';
import { Workspace, type Docs } from '../domain/workspace';
import { moveTask, setRepeat } from './actions';

const W50 = '2026-W50';
const W51 = '2026-W51';
const W52 = '2026-W52';
const today = '2026-12-09';
const weekly: RepeatRule = { every: 1, unit: 'week', weekdays: [], ends: { type: 'never' } };
const on = (...weekdays: number[]): RepeatRule => ({ ...weekly, weekdays });

/** A small stand-in for the app: a set of files, and the actions a person takes on them. */
function world() {
  let docs: Docs = {};
  const dispatch = (command: Command) => {
    const ws = new Workspace(docs);
    apply(ws, command);
    docs = { ...docs, ...ws.changes() };
  };
  const ws = () => new Workspace(docs);
  const find = (id: string) => {
    for (const week of [W50, W51, W52] as const) {
      const task = ws()
        .week(week)
        .tasks.find((t) => t.id === id);
      if (task) return { week, task };
    }
    throw new Error(`no task ${id}`);
  };
  /** The series' tasks in a week as "day:status", in day order. */
  const series = (week: typeof W50 | typeof W51 | typeof W52) =>
    ws()
      .week(week)
      .tasks.filter((t) => t.recurringId && t.status !== 'dropped')
      .map((t) => `${t.day}${t.status === 'done' ? ' done' : ''}`)
      .sort();
  return {
    dispatch,
    ws,
    find,
    series,
    add: (id: string, day: string) =>
      dispatch({ type: 'task.add', week: W50, id, title: 'Take out the bins', day, projectId: null, at: '' }),
    open: (week: typeof W50 | typeof W51 | typeof W52) => dispatch({ type: 'week.materialize', week }),
    repeat: (id: string, rule: RepeatRule | null, restart = false) => {
      const { week, task } = find(id);
      return setRepeat(dispatch, ws(), week, task, rule, today, restart);
    },
    move: (id: string, day: string) => moveTask(dispatch, find(id).week, id, { day }),
  };
}

describe('changing a repeat', () => {
  it('moves the task to the new day and leaves no second copy', () => {
    const app = world();
    app.add('a', '2026-12-10'); // a Thursday
    app.repeat('a', weekly);
    app.open(W51); // the app makes next Thursday's ahead of time
    expect(app.series(W51)).toEqual(['2026-12-17']);

    // Custom: Mondays instead.
    expect(app.repeat('a', on(0))).toBe(W51);
    expect(app.series(W50)).toEqual([]);
    expect(app.series(W51)).toEqual(['2026-12-14']);
    expect(app.find('a').task).toMatchObject({ day: '2026-12-14', occurrence: '2026-12-14', moves: 0 });
    app.open(W51);
    app.open(W52);
    expect(app.series(W51)).toEqual(['2026-12-14']);
    expect(app.series(W52)).toEqual(['2026-12-21']);
  });

  it('moves the task within the same week when the new day is still in it', () => {
    const app = world();
    app.add('a', '2026-12-08'); // a Tuesday
    app.repeat('a', weekly);
    expect(app.repeat('a', on(4))).toBe(W50);
    expect(app.series(W50)).toEqual(['2026-12-11']);
    expect(weekView(app.ws(), W50).days[1]!.tasks).toHaveLength(0);
  });

  it('adds a second weekday without moving the task', () => {
    const app = world();
    app.add('a', '2026-12-08');
    app.repeat('a', weekly);
    app.repeat('a', on(1, 4)); // Tuesdays and Fridays
    expect(app.series(W50)).toEqual(['2026-12-08', '2026-12-11']);
  });

  it('leaves a finished task where it is and carries on from the new rule', () => {
    const app = world();
    app.add('a', '2026-12-10');
    app.repeat('a', weekly);
    app.dispatch({ type: 'task.status', week: W50, id: 'a', status: 'done', at: '2026-12-10T12:00:00.000Z' });
    expect(app.repeat('a', on(0))).toBe(W50);
    app.open(W51);
    expect(app.series(W50)).toEqual(['2026-12-10 done']);
    expect(app.series(W51)).toEqual(['2026-12-14']);
  });

  it('keeps a monthly task on its day', () => {
    const app = world();
    app.add('a', '2026-12-10');
    expect(app.repeat('a', { ...weekly, unit: 'month' })).toBe(W50);
    expect(app.find('a').task).toMatchObject({ day: '2026-12-10', occurrence: '2026-12-10' });
  });
});

describe('moving a repeating task', () => {
  it('moves only that one, until the person moves the whole repeat', () => {
    const app = world();
    app.add('a', '2026-12-10');
    app.repeat('a', weekly);
    app.move('a', '2026-12-14'); // put this one on Monday
    app.open(W51);
    // The repeat has not changed, so Thursday's still arrives.
    expect(app.series(W51)).toEqual(['2026-12-14', '2026-12-17']);

    const { task } = app.find('a');
    const rule = app.ws().recurring[0]!;
    app.repeat('a', movedRule(rule.rule, rule.start, task.occurrence!, task.day!), true);
    app.open(W51);
    app.open(W52);
    expect(app.ws().recurring[0]).toMatchObject({ start: '2026-12-14', rule: { weekdays: [0] } });
    expect(app.series(W51)).toEqual(['2026-12-14']);
    expect(app.series(W52)).toEqual(['2026-12-21']);
  });

  it('can move the whole repeat to an earlier day', () => {
    const app = world();
    app.add('a', '2026-12-10');
    app.repeat('a', weekly);
    app.move('a', '2026-12-08'); // Tuesday of the same week
    const { task } = app.find('a');
    const rule = app.ws().recurring[0]!;
    expect(app.repeat('a', movedRule(rule.rule, rule.start, task.occurrence!, task.day!), true)).toBe(W50);
    app.open(W51);
    expect(app.series(W50)).toEqual(['2026-12-08']);
    expect(app.series(W51)).toEqual(['2026-12-15']);
  });
});

describe('a repeat never shows twice on one day', () => {
  it('lets a task moved onto the next occurrence stand in for it', () => {
    const app = world();
    app.add('a', '2026-12-10');
    app.repeat('a', weekly);
    app.open(W51);
    app.move('a', '2026-12-17'); // a week late, onto next Thursday's
    app.open(W51);
    expect(app.series(W51)).toEqual(['2026-12-17']);
    expect(app.find('a').task).toMatchObject({ day: '2026-12-17', occurrence: '2026-12-17' });
    app.open(W51);
    app.open(W52);
    expect(app.series(W51)).toEqual(['2026-12-17']);
    expect(app.series(W52)).toEqual(['2026-12-24']);
  });

  it('repairs the doubles the old bug left behind', () => {
    // As found in real data: the original moved to Tuesday, the rule set to Tuesdays, and copies made on
    // Tuesday, Wednesday and Friday along the way.
    const app = world();
    const copy = (date: string) => ({
      id: `r1-${date}`,
      title: 'Take out the bins',
      status: 'open',
      day: date,
      order: 0,
      projectId: null,
      createdAt: `${date}T00:00:00.000Z`,
      comments: [],
      moves: 0,
      recurringId: 'r1',
      occurrence: date,
    });
    app.dispatch({
      type: 'files.write',
      files: {
        'recurring.json': JSON.stringify([
          {
            id: 'r1',
            title: 'Take out the bins',
            projectId: null,
            rule: on(1),
            start: '2026-12-11',
            createdAt: '',
          },
        ]),
        'weeks/2026-W51.json': JSON.stringify({
          week: W51,
          tasks: [
            copy('2026-12-18'),
            copy('2026-12-16'),
            { ...copy('2026-12-15'), id: 'a', occurrence: '2026-12-11', moves: 2 },
            copy('2026-12-15'),
          ],
          generated: ['r1@2026-12-18', 'r1@2026-12-16', 'r1@2026-12-15'],
        }),
      },
    });
    app.open(W51);
    app.open(W52);
    expect(app.series(W51)).toEqual(['2026-12-15']);
    expect(app.find('a').task).toMatchObject({ day: '2026-12-15', occurrence: '2026-12-15' });
    expect(app.series(W52)).toEqual(['2026-12-22']);
    app.open(W51);
    expect(app.series(W51)).toEqual(['2026-12-15']);
  });
});

describe('copies made ahead of time', () => {
  it('go away when the repeat is switched off, unless they were touched', () => {
    const app = world();
    app.add('a', '2026-12-10');
    app.repeat('a', weekly);
    app.open(W51);
    app.open(W52);
    app.dispatch({
      type: 'task.comment',
      week: W52,
      id: app.ws().week(W52).tasks[0]!.id,
      comment: { id: 'm1', author: 'you', text: 'Bring the big bin too', at: '' },
    });
    app.repeat('a', null);
    app.open(W51);
    app.open(W52);
    expect(app.find('a').task.recurringId).toBeUndefined();
    expect(app.ws().week(W51).tasks).toHaveLength(0);
    // The one with a comment is the person's now.
    expect(app.ws().week(W52).tasks).toHaveLength(1);
  });

  it('are made again if the rule comes back', () => {
    const app = world();
    app.add('a', '2026-12-10');
    app.repeat('a', weekly);
    app.open(W51);
    app.repeat('a', on(0));
    app.repeat('a', on(3)); // back to Thursdays
    app.open(W51);
    app.open(W52);
    expect(app.series(W51)).toEqual(['2026-12-17']);
    expect(app.series(W52)).toEqual(['2026-12-24']);
  });
});
