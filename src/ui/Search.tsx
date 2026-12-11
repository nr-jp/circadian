/** Search: the bar that sits in the sidebar and at the top of the phone screen, and the results page. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp, useData } from '../app/context';
import { useWeekIds } from '../app/hooks';
import { href, navigate, type Route } from '../app/router';
import { formatDate, formatShort, weekNumber, type ISODate } from '../domain/dates';
import type { Entry } from '../domain/schema';
import { search, type TaskHit } from '../domain/search';
import { paths, type Workspace } from '../domain/workspace';
import { Chip, Empty, NO_AUTOFILL, PageError, PageHeader, PageLoading } from './kit';

/** How many results a section shows before it asks for a narrower search. */
const LIMIT = 100;

export function SearchBar({
  route,
  className = '',
  shortcut = false,
}: {
  route: Route;
  className?: string;
  /** Lets "/" jump to this bar from anywhere on the page. */
  shortcut?: boolean;
}) {
  const query = route.name === 'search' ? route.q : '';
  const [text, setText] = useState(query);
  const input = useRef<HTMLInputElement>(null);
  const searching = route.name === 'search';

  // Follow the address when it changes from outside (back button, a link), but never while the person types.
  useEffect(() => {
    if (document.activeElement !== input.current) setText(query);
  }, [query]);

  useEffect(() => {
    if (!shortcut) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      // A tick box is not a place to type, so "/" still works from one. A text field or a dialog keeps its "/".
      const ticking =
        target instanceof HTMLInputElement && (target.type === 'checkbox' || target.type === 'radio');
      const typing =
        !ticking && (target?.isContentEditable || target?.closest('input, textarea, select, dialog'));
      if (!typing) {
        event.preventDefault();
        input.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [shortcut]);

  return (
    <form className={`search ${className}`} role="search" onSubmit={(event) => event.preventDefault()}>
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
        <circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <path d="m10.5 10.5 3.5 3.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
      <input
        ref={input}
        type="search"
        value={text}
        placeholder="Search"
        aria-label="Search tasks and notes, including finished ones"
        enterKeyHint="search"
        onChange={(event) => {
          setText(event.target.value);
          // Each keystroke replaces the last, so Back leaves search in one step.
          navigate({ name: 'search', q: event.target.value }, { replace: searching });
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return;
          setText('');
          input.current?.blur();
          if (searching) navigate({ name: 'week', week: 'current' });
        }}
        {...NO_AUTOFILL}
      />
    </form>
  );
}

export function SearchPage({ query }: { query: string }) {
  const { today } = useApp();
  const weeks = useWeekIds();
  const data = useData(weeks ? [...weeks.map(paths.week), paths.entries, paths.projects, paths.agents] : []);
  const ready = weeks !== null && data.ready;
  const view = data.view;
  const results = useMemo(() => (ready ? search(view, weeks, query) : null), [ready, view, weeks, query]);

  if (!query.trim()) {
    return (
      <>
        <PageHeader title="Search" />
        <Empty title="Search everything">
          Type a few words to find any task, note, decision or reference, including tasks you finished long
          ago.
        </Empty>
      </>
    );
  }
  if (!results)
    return data.error ? (
      <PageError message={data.error} onRetry={data.retry} />
    ) : (
      <PageLoading label="Searching" />
    );

  const count = results.total === 1 ? '1 result' : `${results.total} results`;
  return (
    <>
      <PageHeader title="Search" sub={`${count} for “${query.trim()}”.`} />
      {results.total === 0 && (
        <Empty title="Nothing found">
          Try fewer words, or a word from a comment or a Claude Project name.
        </Empty>
      )}
      <TaskSection title="To do" hits={results.open} view={view} today={today} />
      <TaskSection title="Done" hits={results.done} view={view} today={today} />
      <TaskSection title="Dropped" hits={results.dropped} view={view} today={today} />
      {results.entries.length > 0 && (
        <section className="day results">
          <header className="dh">
            <h2>Notes, decisions and references</h2>
            <span className="dh-count">{results.entries.length}</span>
          </header>
          <ul className="rows">
            {results.entries.slice(0, LIMIT).map((entry) => (
              <EntryResult key={entry.id} entry={entry} view={view} today={today} />
            ))}
          </ul>
          <More shown={LIMIT} total={results.entries.length} />
        </section>
      )}
    </>
  );
}

function TaskSection({
  title,
  hits,
  view,
  today,
}: {
  title: string;
  hits: TaskHit[];
  view: Workspace;
  today: ISODate;
}) {
  if (!hits.length) return null;
  return (
    <section className="day results">
      <header className="dh">
        <h2>{title}</h2>
        <span className="dh-count">{hits.length}</span>
      </header>
      <ul className="rows">
        {hits.slice(0, LIMIT).map(({ week, task }) => {
          const project = view.projects.find((p) => p.id === task.projectId);
          const agent = view.agents.find((a) => a.id === task.assignee);
          const finished = task.completedAt?.slice(0, 10);
          const place = task.day ? day(task.day, today) : `Unsorted, week ${weekNumber(week)}`;
          return (
            <li
              key={`${week}/${task.id}`}
              className={`row result ${task.status === 'open' ? '' : 'row-is-done'}`}
            >
              <a
                className={`row-title ${task.status === 'open' ? '' : 'row-done'}`}
                href={href({ name: 'week', week, taskId: task.id })}
              >
                {task.title}
              </a>
              <span className="result-meta">
                {project && <Chip>{project.name}</Chip>}
                {agent && <Chip className="chip-agent">{agent.name}</Chip>}
                <span className="result-when">
                  {task.status === 'done' && finished ? `Done ${day(finished, today)}` : place}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
      <More shown={LIMIT} total={hits.length} />
    </section>
  );
}

const KIND: Record<Entry['type'], string> = { note: 'Note', decision: 'Decision', reference: 'Reference' };

function EntryResult({ entry, view, today }: { entry: Entry; view: Workspace; today: ISODate }) {
  const project = view.projects.find((p) => p.id === entry.projectId);
  const made = entry.createdAt.slice(0, 10);
  return (
    <li className="row result">
      {project ? (
        <a className="row-title" href={href({ name: 'project', id: project.id })}>
          {entry.text}
        </a>
      ) : (
        <span className="row-title">{entry.text}</span>
      )}
      <span className="result-meta">
        <Chip>{KIND[entry.type]}</Chip>
        {project && <Chip>{project.name}</Chip>}
        {made && <span className="result-when">{day(made, today)}</span>}
      </span>
    </li>
  );
}

function More({ shown, total }: { shown: number; total: number }) {
  if (total <= shown) return null;
  return (
    <p className="results-more">
      Showing the first {shown} of {total}. Add a word to narrow it down.
    </p>
  );
}

/** A date for a result: short within this year, with the year for anything older or further out. */
function day(date: ISODate, today: ISODate): string {
  return date.slice(0, 4) === today.slice(0, 4) ? formatShort(date) : formatDate(date);
}
