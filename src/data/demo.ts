/** Sample data for trying Circadian without connecting anything. Built around today's date. */
import { apply, type Command } from '../domain/commands';
import { addDays, monthOf, weekDays, weekIdOf, weekdayOf, type ISODate } from '../domain/dates';
import { paths, serialize, Workspace } from '../domain/workspace';
import type { DocumentStore } from './store';

export async function seedDemo(store: DocumentStore, today: ISODate): Promise<void> {
  const week = weekIdOf(today);
  const days = weekDays(week);
  const index = weekdayOf(today);
  const at = new Date().toISOString();
  const ws = new Workspace({});
  const run = (command: Command) => apply(ws, command);
  let counter = 0;

  const add = (title: string, day: ISODate | null, projectId: string, done = false) => {
    const id = `demo-${++counter}`;
    run({ type: 'task.add', week, id, title, day, projectId, at });
    if (done) run({ type: 'task.status', week, id, status: 'done', at });
    return id;
  };

  run({ type: 'setup.init', at, files: {} });
  for (const name of ['Bloom', 'Work', 'Startup', 'Home', 'Family'])
    run({ type: 'project.save', id: name.toLowerCase(), name });

  const earlier = [
    ['Export the monday board before it closes', 'work'],
    ['Decide on the new to-do setup', 'startup'],
    ['Send the roadmap notes', 'work'],
    ['Renew the parking permit', 'home'],
  ] as const;
  days.slice(0, index).forEach((day, i) => {
    const [title, project] = earlier[i % earlier.length]!;
    add(title, day, project, true);
  });

  const sow = add('Chase the SOW open questions', today, 'work');
  for (const day of [addDays(today, 1), addDays(today, 2), today])
    run({ type: 'task.move', from: week, to: week, id: sow, day });
  run({
    type: 'task.comment',
    week,
    id: sow,
    comment: {
      id: 'demo-c1',
      author: 'you',
      text: 'Break it down:\n1. Scope of support after launch\n2. Timeline for the first release\n3. Who signs on their side',
      at,
    },
  });
  run({
    type: 'task.comment',
    week,
    id: sow,
    comment: {
      id: 'demo-c2',
      captureId: 'demo-capture',
      author: 'claude',
      text: 'Moved to today from your voice note. This is the third move.',
      at,
    },
  });
  add('List my top-level areas', today, 'startup');
  add('Write up the Bloom onboarding idea', today, 'bloom');
  add('Book the car in for a service', today, 'home', true);

  const later = days.slice(index + 1);
  if (later[0]) {
    add('Test voice capture with ten real notes', later[0], 'startup');
    const prep = add('Prep for one-to-ones', later[0], 'work');
    run({
      type: 'task.repeat',
      week,
      id: prep,
      recurringId: 'demo-weekly',
      rule: { every: 1, unit: 'week', weekdays: [], ends: { type: 'never' } },
      today,
      at,
    });
  }
  if (later[1]) add('Read the weekly review', later[1], 'startup');
  add('Read up on local-first sync', null, 'startup');

  const captureId = 'demo-capture';
  ws.writeText(
    paths.captures(monthOf(today)),
    serialize([
      {
        id: captureId,
        at,
        text: 'Circadian, tomorrow chase the SOW. Baby name idea, Wren. And for Bloom, let people skip the tour.',
        source: 'claude',
      },
    ]),
  );
  ws.saveInbox([
    {
      id: 'demo-i1',
      type: 'task',
      text: 'Chase the SOW',
      projectId: 'work',
      day: addDays(today, 1),
      captureId,
      createdAt: at,
    },
    {
      id: 'demo-i2',
      type: 'note',
      text: 'Baby name: Wren',
      projectId: 'home',
      day: null,
      captureId,
      createdAt: at,
    },
    {
      id: 'demo-i3',
      type: 'note',
      text: 'Let people skip the tour',
      projectId: 'bloom',
      day: null,
      captureId,
      createdAt: at,
    },
  ]);
  ws.saveEntries([
    {
      id: 'demo-e1',
      type: 'decision',
      text: 'All three SOW questions get answered before anything is signed.',
      projectId: 'work',
      createdAt: at,
    },
    {
      id: 'demo-e2',
      type: 'note',
      text: 'A weekly review that writes itself from the capture log.',
      projectId: 'startup',
      createdAt: at,
    },
  ]);
  const standup = new Date(`${today}T10:00:00`);
  ws.writeText(
    paths.events,
    serialize({
      syncedAt: at,
      events: [
        {
          id: 'demo-ev1',
          title: 'Team stand-up',
          start: standup.toISOString(),
          end: new Date(standup.getTime() + 900_000).toISOString(),
          allDay: false,
          calendar: 'Work',
        },
      ],
    }),
  );

  // An earlier note that is already sorted, and a task handed to an agent, so both states show.
  const dayBefore = new Date(Date.now() - 26 * 3_600_000).toISOString();
  ws.writeText(
    paths.captures(monthOf(today)),
    serialize([
      ...ws.captures(monthOf(today)),
      {
        id: 'demo-capture-0',
        at: dayBefore,
        text: 'Circadian, book the car in for a service this week. And have Claude read up on local-first sync.',
        source: 'claude',
      },
    ]),
  );
  const doc = ws.week(week);
  for (const task of doc.tasks) {
    if (task.title === 'Book the car in for a service') task.captureId = 'demo-capture-0';
    if (task.title === 'Read up on local-first sync') {
      task.captureId = 'demo-capture-0';
      task.assignee = 'claude';
    }
  }
  ws.saveWeek(doc);

  const changes = ws.changes();
  await store.transact(Object.keys(changes), () => changes, 'Add sample data');
}
