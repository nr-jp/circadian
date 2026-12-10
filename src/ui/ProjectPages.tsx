/** Claude Projects: one page per project, holding its open tasks and everything filed under it. */
import { useEffect, useState } from 'react';
import { setDone } from '../app/actions';
import { useApp, useData, useDispatch } from '../app/context';
import { href } from '../app/router';
import { formatShort, isWeekId, shiftWeek, weekIdOf, weekNumber, type WeekId } from '../domain/dates';
import type { Entry, Task } from '../domain/schema';
import { paths } from '../domain/workspace';
import { Chip, Empty, PageError, PageHeader, PageLoading } from './kit';

const WEEKS_BACK = 8;
const SECTIONS: { type: Entry['type']; title: string }[] = [
  { type: 'decision', title: 'Decisions' },
  { type: 'idea', title: 'Ideas' },
  { type: 'note', title: 'Notes' },
  { type: 'reference', title: 'References' },
];

/** Week files from a couple of months back onwards, which is where open tasks can still be. */
function useRecentWeeks(): WeekId[] | null {
  const { store, today } = useApp();
  const [weeks, setWeeks] = useState<WeekId[] | null>(null);
  const earliest = shiftWeek(weekIdOf(today), -WEEKS_BACK);
  useEffect(() => {
    let cancelled = false;
    store
      .list('weeks/')
      .then(
        (files) =>
          !cancelled &&
          setWeeks(
            files.map((file) => file.slice(6, 14)).filter((week) => isWeekId(week) && week >= earliest),
          ),
      )
      .catch(() => !cancelled && setWeeks([]));
    return () => {
      cancelled = true;
    };
  }, [store, earliest]);
  return weeks;
}

export function ProjectsPage() {
  const data = useData([paths.projects]);
  if (!data.ready)
    return data.error ? <PageError message={data.error} onRetry={data.retry} /> : <PageLoading />;
  const projects = data.view.projects.filter((p) => !p.archived);
  return (
    <>
      <PageHeader title="Claude Projects" sub="Named to match your projects in Claude.">
        <a className="btn" href={href({ name: 'settings' })}>
          Manage
        </a>
      </PageHeader>
      {projects.length === 0 && (
        <Empty title="No Claude Projects yet">Add them in Settings, using the same names as in Claude.</Empty>
      )}
      <ul className="rows card-list">
        {projects.map((project) => (
          <li key={project.id} className="row">
            <a className="row-title" href={href({ name: 'project', id: project.id })}>
              {project.name}
            </a>
          </li>
        ))}
      </ul>
    </>
  );
}

export function ProjectPage({ id }: { id: string }) {
  const dispatch = useDispatch();
  const weeks = useRecentWeeks();
  const data = useData([paths.projects, paths.entries, ...(weeks ?? []).map(paths.week)]);

  if (!weeks || !data.ready)
    return data.error ? <PageError message={data.error} onRetry={data.retry} /> : <PageLoading />;

  const project = data.view.projects.find((p) => p.id === id);
  if (!project)
    return <Empty title="This Claude Project does not exist">It may have been renamed or removed.</Empty>;

  const open: { week: WeekId; task: Task }[] = weeks.flatMap((week) =>
    data.view
      .week(week)
      .tasks.filter((task) => task.projectId === id && task.status === 'open')
      .map((task) => ({ week, task })),
  );
  const entries = data.view.entries.filter((entry) => entry.projectId === id);

  return (
    <>
      <PageHeader
        title={project.name}
        sub="Claude Project. Claude reads this page as context in the project of the same name."
      />

      <section className="day">
        <header className="dh">
          <h2>To do</h2>
          <span className="dh-count">{open.length ? `${open.length} open` : ''}</span>
        </header>
        {open.length === 0 && <p className="muted pad">Nothing open.</p>}
        <ul className="rows">
          {open.map(({ week, task }) => (
            <li key={task.id} className="row">
              <input
                type="checkbox"
                className="check"
                checked={false}
                aria-label={`Done: ${task.title}`}
                onChange={() => setDone(dispatch, week, task, true)}
              />
              <a className="row-title" href={href({ name: 'week', week, taskId: task.id })}>
                {task.title}
              </a>
              <Chip>{task.day ? formatShort(task.day) : `Unsorted, week ${weekNumber(week)}`}</Chip>
            </li>
          ))}
        </ul>
      </section>

      {SECTIONS.map(({ type, title }) => {
        const list = entries.filter((entry) => entry.type === type);
        if (!list.length) return null;
        return (
          <section key={type} className="day">
            <header className="dh">
              <h2>{title}</h2>
              <span className="dh-count">{list.length}</span>
            </header>
            <ul className="rows">
              {list.map((entry) => (
                <li key={entry.id} className="row">
                  <span className="row-title">{entry.text}</span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </>
  );
}
