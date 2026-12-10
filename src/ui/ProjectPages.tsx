/** Claude Projects: one page per project, holding its open tasks, what was filed under it, and links back to Claude. */
import { useState, type FormEvent } from 'react';
import { setDone } from '../app/actions';
import { useData, useDispatch } from '../app/context';
import { useRecentWeeks } from '../app/hooks';
import { href } from '../app/router';
import { formatShort, formatStamp, weekNumber, type WeekId } from '../domain/dates';
import { newId } from '../domain/ids';
import type { Entry, Project, Task } from '../domain/schema';
import { paths, type Workspace } from '../domain/workspace';
import { Chip, Empty, NO_AUTOFILL, PageError, PageHeader, PageLoading } from './kit';
import { ExternalLink } from './Outcomes';

const SECTIONS: { type: Entry['type']; title: string }[] = [
  { type: 'decision', title: 'Decisions' },
  { type: 'note', title: 'Notes' },
  { type: 'reference', title: 'References' },
];

const isLink = (value: string) => /^https:\/\/\S+$/i.test(value.trim());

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
  const data = useData([paths.projects, paths.entries, paths.links, ...(weeks ?? []).map(paths.week)]);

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
      >
        {project.claudeUrl && (
          <ExternalLink className="btn" url={project.claudeUrl}>
            Open in Claude
          </ExternalLink>
        )}
      </PageHeader>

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

      <InClaude project={project} view={data.view} />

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

/** Links back to the project in Claude: the project itself, and conversations and artifacts from it. */
function InClaude({ project, view }: { project: Project; view: Workspace }) {
  const dispatch = useDispatch();
  const [projectUrl, setProjectUrl] = useState('');
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const links = view.links
    .filter((link) => link.projectId === project.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const saveProjectUrl = (event: FormEvent) => {
    event.preventDefault();
    if (!isLink(projectUrl)) return;
    dispatch({ type: 'project.link', id: project.id, claudeUrl: projectUrl.trim() });
    setProjectUrl('');
  };

  const addLink = (event: FormEvent) => {
    event.preventDefault();
    if (!isLink(url)) return;
    const clean = url.trim();
    dispatch({
      type: 'link.add',
      link: {
        id: newId(),
        kind: clean.includes('/artifact') ? 'artifact' : 'conversation',
        title: title.trim() || 'Untitled',
        url: clean,
        projectId: project.id,
        createdAt: new Date().toISOString(),
      },
    });
    setTitle('');
    setUrl('');
  };

  return (
    <section className="day">
      <header className="dh">
        <h2>In Claude</h2>
        <span className="dh-note">Conversations and artifacts from this project</span>
        <span className="dh-count">{links.length || ''}</span>
        {project.claudeUrl && (
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => dispatch({ type: 'project.link', id: project.id, claudeUrl: null })}
          >
            Unlink project
          </button>
        )}
      </header>
      {!project.claudeUrl && (
        <form className="add" onSubmit={saveProjectUrl}>
          <input
            value={projectUrl}
            onChange={(event) => setProjectUrl(event.target.value)}
            placeholder="Paste the link to this project in Claude"
            aria-label="Link to this project in Claude"
            inputMode="url"
            {...NO_AUTOFILL}
          />
          {isLink(projectUrl) && (
            <button type="submit" className="btn btn-sm btn-primary">
              Save
            </button>
          )}
        </form>
      )}
      <ul className="rows">
        {links.map((link) => (
          <li key={link.id} className="row">
            <Chip>{link.kind === 'artifact' ? 'Artifact' : 'Conversation'}</Chip>
            <ExternalLink className="row-title" url={link.url}>
              {link.title || link.url}
            </ExternalLink>
            {link.createdAt && <span className="muted small hide-narrow">{formatStamp(link.createdAt)}</span>}
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => dispatch({ type: 'link.remove', id: link.id })}
            >
              Remove
            </button>
          </li>
        ))}
      </ul>
      <form className="add add-link" onSubmit={addLink}>
        <input
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Name it"
          aria-label="Name of the conversation or artifact"
          {...NO_AUTOFILL}
        />
        <input
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          placeholder="Paste a conversation or artifact link"
          aria-label="Link to a conversation or artifact in Claude"
          inputMode="url"
          {...NO_AUTOFILL}
        />
        {isLink(url) && (
          <button type="submit" className="btn btn-sm btn-primary">
            Add
          </button>
        )}
      </form>
      <p className="muted small pad">
        Claude adds links here when it makes an artifact for this project, or when it can see the
        conversation. You can paste one too.
      </p>
    </section>
  );
}
