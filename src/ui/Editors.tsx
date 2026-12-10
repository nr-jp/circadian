/** Forms shared by Settings and the first-time setup. */
import { useState, type FormEvent } from 'react';
import { useApp, useData, useDispatch, useEngine } from '../app/context';
import { repositoryName } from '../app/session';
import { formatStamp } from '../domain/dates';
import { newId, slugify } from '../domain/ids';
import { paths } from '../domain/workspace';
import { calendarSyncFiles, claudeInstruction, starterFiles, WORKFLOW_PATH } from '../data/template';
import { Arc, Loader } from './Arc';
import { CopyButton, useTodayIndex } from './kit';

export function ProjectsEditor() {
  const dispatch = useDispatch();
  const { view, ready } = useData([paths.projects]);
  const [name, setName] = useState('');
  const projects = view.projects;

  const add = (event: FormEvent) => {
    event.preventDefault();
    const clean = name.trim();
    if (!clean) return;
    dispatch({
      type: 'project.save',
      id: slugify(
        clean,
        projects.map((p) => p.id),
      ),
      name: clean,
    });
    setName('');
  };

  if (!ready) return <p className="muted">Loading…</p>;
  return (
    <div className="editor">
      <ul className="rows card-list">
        {projects.map((project) => (
          <li key={project.id} className="row">
            <input
              className="inline-input"
              aria-label={`Name of ${project.name}`}
              defaultValue={project.name}
              key={project.name}
              disabled={project.archived}
              onBlur={(event) =>
                event.target.value.trim() &&
                event.target.value.trim() !== project.name &&
                dispatch({ type: 'project.save', id: project.id, name: event.target.value })
              }
            />
            <button
              type="button"
              className="btn btn-sm"
              onClick={() =>
                dispatch({ type: 'project.archive', id: project.id, archived: !project.archived })
              }
            >
              {project.archived ? 'Restore' : 'Archive'}
            </button>
          </li>
        ))}
      </ul>
      <form className="inline-form" onSubmit={add}>
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Name, exactly as in Claude"
          aria-label="New Claude Project name"
        />
        <button type="submit" className="btn" disabled={!name.trim()}>
          Add
        </button>
      </form>
    </div>
  );
}

export function ClaudeInstruction() {
  const { session } = useApp();
  if (session.mode === 'demo')
    return <p className="muted">Connect your own repository to get the line to give Claude.</p>;
  const text = claudeInstruction(repositoryName(session));
  return (
    <div className="editor">
      <ol className="steps-list">
        <li>
          In Claude, open Settings, then Connectors, and connect GitHub. Give it access to{' '}
          {repositoryName(session)}.
        </li>
        <li>Add this line to your instructions for Claude, so it works in every chat:</li>
      </ol>
      <blockquote className="quote">{text}</blockquote>
      <CopyButton text={text} label="Copy the line" />
    </div>
  );
}

export function CalendarsEditor() {
  const { session } = useApp();
  const dispatch = useDispatch();
  const { view, ready } = useData([paths.calendars, paths.events, WORKFLOW_PATH]);
  const { pending } = useEngine();
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const calendars = view.calendars;
  const installed = view.exists(WORKFLOW_PATH);
  const validUrl = /^(https?|webcal):\/\/\S+$/i.test(url.trim());

  const add = (event: FormEvent) => {
    event.preventDefault();
    if (!validUrl) return;
    dispatch({
      type: 'calendars.save',
      calendars: [...calendars, { id: newId(8), name: name.trim() || 'Calendar', url: url.trim() }],
    });
    setName('');
    setUrl('');
  };

  if (session.mode === 'demo')
    return (
      <p className="muted">
        Calendars sync through a scheduled job in your own repository, so they are not available with sample
        data.
      </p>
    );
  if (!ready) return <p className="muted">Loading…</p>;
  return (
    <div className="editor">
      <p className="muted">
        Paste the private “secret address in iCal format” from Google Calendar, or the published ICS link from
        Outlook. Links are stored only in your private repository. Events flow one way, into Circadian.
      </p>
      <ul className="rows card-list">
        {calendars.map((calendar) => (
          <li key={calendar.id} className="row">
            <span className="row-title">{calendar.name}</span>
            <span className="muted small">
              {new URL(calendar.url.replace(/^webcal:/i, 'https:')).hostname}
            </span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() =>
                dispatch({ type: 'calendars.save', calendars: calendars.filter((c) => c.id !== calendar.id) })
              }
            >
              Remove
            </button>
          </li>
        ))}
      </ul>
      <form className="inline-form" onSubmit={add}>
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Name, such as Work"
          aria-label="Calendar name"
        />
        <input
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          placeholder="https://…/basic.ics"
          aria-label="Private calendar link"
          inputMode="url"
        />
        <button type="submit" className="btn" disabled={!validUrl}>
          Add
        </button>
      </form>
      <div className="status-line">
        {installed ? (
          <p>
            <strong>Hourly sync is installed.</strong>{' '}
            {view.events.syncedAt
              ? `Calendars last changed ${formatStamp(view.events.syncedAt)}.`
              : 'The first sync runs within the hour.'}
          </p>
        ) : (
          <>
            <p>
              <strong>Hourly sync is not installed yet.</strong> It is a small scheduled job that lives in
              your repository. Your access token needs the “Workflows: read and write” permission for this one
              step.
            </p>
            <button
              type="button"
              className="btn btn-primary"
              disabled={pending > 0}
              onClick={() => dispatch({ type: 'files.write', files: calendarSyncFiles })}
            >
              Install hourly sync
            </button>
          </>
        )}
      </div>
    </div>
  );
}

export function InstallGuide() {
  const day = useTodayIndex();
  return (
    <div className="install">
      <div className="install-head">
        <div className="app-icon" aria-hidden="true">
          <Arc size={52} day={day} />
        </div>
        <p className="muted">
          Circadian opens full screen from your Home Screen, like any other app. No app store.
        </p>
      </div>
      <section className="card">
        <h3>iPhone and iPad</h3>
        <ol className="steps-list">
          <li>Open Circadian in Safari.</li>
          <li>
            Tap <strong>Share</strong>.
          </li>
          <li>
            Tap <strong>Add to Home Screen</strong>.
          </li>
          <li>
            Open it from the Home Screen. If it asks, connect once more: on iPhone an installed app keeps its
            own sign-in.
          </li>
        </ol>
      </section>
      <section className="card">
        <h3>Android</h3>
        <ol className="steps-list">
          <li>Open Circadian in Chrome.</li>
          <li>
            Tap the <strong>menu</strong>, top right.
          </li>
          <li>
            Tap <strong>Add to Home screen</strong>, then Install.
          </li>
        </ol>
      </section>
    </div>
  );
}

/** Writes the starting files into the data repository, and keeps Claude's instructions up to date. */
export function RepositoryFiles({ quietWhenReady = false }: { quietWhenReady?: boolean }) {
  const { session } = useApp();
  const dispatch = useDispatch();
  const day = useTodayIndex();
  const { view, ready, error, retry } = useData([paths.meta, 'AGENTS.md', 'README.md']);
  const { pending } = useEngine();
  if (session.mode === 'demo') return null;
  const files = starterFiles(repositoryName(session));
  const upToDate =
    Boolean(view.meta) && Object.entries(files).every(([path, text]) => view.text(path) === text);
  const write = () => dispatch({ type: 'setup.init', at: new Date().toISOString(), files });

  if (error && !ready) {
    return (
      <p className="form-error" role="alert">
        {error}{' '}
        <button type="button" className="link" onClick={retry}>
          Try again
        </button>
      </p>
    );
  }
  if (!ready || pending > 0) {
    return quietWhenReady ? null : (
      <p className="status-line">
        <Loader size={22} day={day} label="Working" />{' '}
        {ready ? 'Writing to your repository…' : 'Looking at your repository…'}
      </p>
    );
  }
  if (upToDate) {
    return quietWhenReady ? null : (
      <p className="status-line">
        <Arc size={22} day={day} /> <strong>Your repository is ready.</strong>
      </p>
    );
  }
  return (
    <div className="status-line">
      <p>
        {view.meta
          ? 'The instructions Claude follows in your repository are out of date. Update them so Claude files things the current way.'
          : 'Nothing has been written yet.'}
      </p>
      <button type="button" className="btn btn-primary" onClick={write}>
        {view.meta ? 'Update the instructions' : 'Set up my repository'}
      </button>
    </div>
  );
}
