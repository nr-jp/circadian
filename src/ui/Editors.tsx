/** Forms shared by Settings and the first-time setup. */
import { useState, type FormEvent } from 'react';
import { useApp, useData, useDispatch, useEngine } from '../app/context';
import { repositoryName } from '../app/session';
import { formatStamp } from '../domain/dates';
import { newId, slugify } from '../domain/ids';
import { paths } from '../domain/workspace';
import {
  AGENT_EXAMPLES,
  agentInstruction,
  HANDOFF_EXAMPLE,
  calendarSyncFiles,
  claudeInstruction,
  starterFiles,
  VOICE_EXAMPLES,
  WORKFLOW_PATH,
} from '../data/template';
import { Arc, Loader } from './Arc';
import { CopyButton, NO_AUTOFILL, useTodayIndex } from './kit';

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

function TryThis({ examples }: { examples: readonly { say: string; does: string }[] }) {
  return (
    <ul className="try">
      {examples.map((example) => (
        <li key={example.say}>
          <div>
            <p>“{example.say}”</p>
            <p className="muted small">{example.does}</p>
          </div>
          <CopyButton text={example.say} />
        </li>
      ))}
    </ul>
  );
}

/** How to leave a voice note, with things to try. */
export function VoiceNoteGuide() {
  return (
    <div className="editor">
      <ol className="steps-list">
        <li>Open a new chat in Claude and tap the microphone on your keyboard.</li>
        <li>
          Start with the word <strong>Circadian</strong>. That one word is what tells Claude the note is for
          here.
        </li>
        <li>
          Say everything in one go. Claude saves it word for word, splits it up, and files each part with a
          best guess.
        </li>
        <li>Open Captures here and say yes, or put things where they belong. It updates within a minute.</li>
      </ol>
      <h3>Try this</h3>
      <TryThis examples={VOICE_EXAMPLES} />
    </div>
  );
}

/** Circadian as the one list of work that other agents take from and report back to. */
export function AgentsGuide() {
  const { session } = useApp();
  const dispatch = useDispatch();
  const { view, ready } = useData([paths.agents]);
  const [name, setName] = useState('');
  const agents = view.agents;
  const repository = session.mode === 'demo' ? null : repositoryName(session);

  const add = (event: FormEvent) => {
    event.preventDefault();
    const clean = name.trim();
    if (!clean) return;
    const id = slugify(
      clean,
      agents.map((agent) => agent.id),
    );
    dispatch({ type: 'agents.save', agents: [...agents, { id, name: clean }] });
    setName('');
  };

  return (
    <div className="editor">
      <p className="muted">
        Circadian is plain files in your own repository, so any agent that can open that repository can work
        from it. Use it as the one backlog for all of them: you plan the week here, hand a task to an agent,
        and it reports back as a comment on that task, signed with its name.
      </p>

      <h3>Your agents</h3>
      {ready && (
        <ul className="rows card-list">
          {agents.map((agent) => (
            <li key={agent.id} className="row">
              <span className="row-title">{agent.name}</span>
              {repository && (
                <CopyButton text={agentInstruction(repository, agent)} label="Copy its instruction" />
              )}
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  dispatch({ type: 'agents.save', agents: agents.filter((a) => a.id !== agent.id) })
                }
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      <form className="inline-form" onSubmit={add}>
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Add an agent, such as Dot or Muse"
          aria-label="New agent name"
          {...NO_AUTOFILL}
        />
        <button type="submit" className="btn" disabled={!name.trim()}>
          Add
        </button>
      </form>

      <h3>Set one up</h3>
      <ol className="steps-list">
        <li>
          In the agent, connect GitHub and give it access to your Circadian data repository. To report back it
          needs to be allowed to write, not only read.
        </li>
        <li>
          Copy its instruction from the list above and give it to the agent once, as a standing instruction.
          {repository ? '' : ' Connect your own repository to get it.'}
        </li>
        <li>
          Hand it work: on a task choose <strong>More</strong>, then set who does it. Or say it to Claude: “
          {HANDOFF_EXAMPLE}”
        </li>
      </ol>

      <h3>Try this, said to the agent</h3>
      <TryThis examples={AGENT_EXAMPLES} />
      <p className="muted small">
        An agent you connect can read everything in your Circadian data, not only the tasks handed to it.
        Connect the ones you trust with all of it. An agent that can only read can still take work from here
        and report in its own chat.
      </p>
    </div>
  );
}
