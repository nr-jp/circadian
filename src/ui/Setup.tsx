/** First-time setup in six steps. It can be run again from Settings at any time. */
import { useState, type FormEvent, type ReactNode } from 'react';
import { useApp, useData, useDispatch, useEngine } from '../app/context';
import { DEMO_KEY, parseRepository, repositoryName, type Session } from '../app/session';
import { seedDemo } from '../data/demo';
import { GitHubStore } from '../data/githubStore';
import { LocalStore } from '../data/localStore';
import { messageOf } from '../data/store';
import { starterFiles } from '../data/template';
import { today as todayDate, weekdayOf } from '../domain/dates';
import { paths } from '../domain/workspace';
import { Arc, Loader, Lockup } from './Arc';
import { CalendarsEditor, ClaudeInstruction, InstallGuide, ProjectsEditor } from './Editors';

const STEPS = [
  'Connect GitHub',
  'Create your data',
  'Connect Claude',
  'Match your Claude Projects',
  'Add calendars',
  'First voice note',
] as const;

function Frame({
  step,
  children,
  onStep,
}: {
  step: number;
  children: ReactNode;
  onStep?: (step: number) => void;
}) {
  const day = weekdayOf(todayDate());
  return (
    <div className="setup">
      <aside className="setup-side">
        <Lockup day={day} />
        <ol className="setup-steps">
          {STEPS.map((title, index) => {
            const number = index + 1;
            const state = number < step ? 'done' : number === step ? 'current' : 'todo';
            return (
              <li
                key={title}
                className={`setup-step setup-${state}`}
                aria-current={state === 'current' ? 'step' : undefined}
              >
                <button
                  type="button"
                  disabled={!onStep || number === 1 || state === 'current'}
                  onClick={() => onStep?.(number)}
                >
                  <Arc
                    size={24}
                    day={day}
                    progress={state === 'done' ? 1 : state === 'current' ? 0.5 : 0}
                    weight={18}
                  />
                  <span>
                    {number}. {title}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </aside>
      <main className="setup-main">{children}</main>
    </div>
  );
}

/** Step 1 runs before there is a session, so it stands alone. */
export function Connect({ onSession }: { onSession: (session: Session, setupDone: boolean) => void }) {
  const [repository, setRepository] = useState('');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const day = weekdayOf(todayDate());

  const connect = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = parseRepository(repository);
    if (!parsed) return setError('Write the repository as owner/name, for example nick/circadian-data.');
    setBusy(true);
    setError(null);
    try {
      const config = { ...parsed, branch: 'main', token: token.trim() };
      const info = await new GitHubStore(config).describe();
      if (!info.private)
        throw new Error(
          'That repository is public, so anyone could read your tasks. Make it private on GitHub, then connect again.',
        );
      if (!info.canWrite)
        throw new Error(
          'The access token can read that repository but not write to it. It needs “Contents: read and write”.',
        );
      onSession({ mode: 'github', ...config, branch: info.defaultBranch || 'main' }, false);
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setBusy(false);
    }
  };

  const trySample = async () => {
    setBusy(true);
    const store = new LocalStore(DEMO_KEY);
    if (store.isEmpty) await seedDemo(store, todayDate());
    onSession({ mode: 'demo' }, true);
  };

  return (
    <Frame step={1}>
      <h1>Runs on your day.</h1>
      <p className="lead">
        Circadian keeps your tasks and notes in a private GitHub repository that only you can open. This app
        and Claude both work from it.
      </p>

      <ol className="steps-list">
        <li>
          <a
            href="https://github.com/new?name=circadian-data&visibility=private"
            target="_blank"
            rel="noreferrer"
          >
            Create a private repository
          </a>{' '}
          called circadian-data. Leave it empty.
        </li>
        <li>
          <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">
            Create a fine-grained access token
          </a>{' '}
          that can reach <em>only that repository</em>, with <strong>Contents: read and write</strong>. Add{' '}
          <strong>Workflows: read and write</strong> if you want calendars.
        </li>
        <li>Paste both here. The token stays in this browser and is sent only to GitHub.</li>
      </ol>

      <form className="form" onSubmit={connect}>
        <label>
          Repository
          <input
            value={repository}
            onChange={(event) => setRepository(event.target.value)}
            placeholder="owner/circadian-data"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            required
          />
        </label>
        <label>
          Access token
          <input
            type="password"
            value={token}
            onChange={(event) => setToken(event.target.value)}
            placeholder="github_pat_…"
            autoComplete="off"
            required
          />
        </label>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="actions">
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? <Loader size={18} day={day} mono label="Connecting" /> : null}
            Connect
          </button>
          <button type="button" className="btn" disabled={busy} onClick={() => void trySample()}>
            Try it with sample data
          </button>
        </div>
      </form>
    </Frame>
  );
}

/** Steps 2 to 6, once connected. */
export function Setup({
  step,
  onStep,
  onDone,
}: {
  step: number;
  onStep: (step: number) => void;
  onDone: () => void;
}) {
  const { session, signOut } = useApp();
  const current = Math.min(Math.max(step, 2), STEPS.length);
  const next = () => (current >= STEPS.length ? onDone() : onStep(current + 1));

  return (
    <Frame step={current} onStep={onStep}>
      {current === 2 && <CreateData />}
      {current === 3 && (
        <>
          <h1>Connect Claude</h1>
          <p className="lead">Claude reads and writes the same repository. Two small steps, once.</p>
          <ClaudeInstruction />
        </>
      )}
      {current === 4 && (
        <>
          <h1>Match your Claude Projects</h1>
          <p className="lead">
            Add the projects you keep in Claude, with the same names. Circadian files things under them, and
            each Claude Project can then use its page as context.
          </p>
          <ProjectsEditor />
        </>
      )}
      {current === 5 && (
        <>
          <h1>Add calendars</h1>
          <p className="lead">Optional. Your meetings appear inside each day, read only.</p>
          <CalendarsEditor />
        </>
      )}
      {current === 6 && (
        <>
          <h1>Leave your first voice note</h1>
          <p className="lead">
            Open Claude, tap the microphone on your keyboard, and start with the word “Circadian”.
          </p>
          <blockquote className="quote">
            “Circadian, tomorrow chase the SOW. And remind me to book the car in.”
          </blockquote>
          <p className="muted">
            Claude saves what you said word for word, files each part with a best guess, and it shows up in
            your Inbox for a yes.
          </p>
          <h2>Put it on your phone</h2>
          <InstallGuide />
        </>
      )}

      <div className="actions setup-actions">
        <button type="button" className="btn btn-primary" onClick={next}>
          {current >= STEPS.length ? 'Open my week' : 'Continue'}
        </button>
        {current > 2 && (
          <button type="button" className="btn" onClick={() => onStep(current - 1)}>
            Back
          </button>
        )}
        <span className="muted small setup-account">
          {repositoryName(session)}.{' '}
          <button type="button" className="link" onClick={signOut}>
            Use a different repository
          </button>
        </span>
      </div>
    </Frame>
  );
}

function CreateData() {
  const { session, today } = useApp();
  const dispatch = useDispatch();
  const { view, ready, error, retry } = useData([paths.meta, 'AGENTS.md', 'README.md']);
  const { pending } = useEngine();
  const repository = repositoryName(session);
  const files = starterFiles(repository);
  const upToDate =
    Boolean(view.meta) && Object.entries(files).every(([path, text]) => view.text(path) === text);
  const write = () => dispatch({ type: 'setup.init', at: new Date().toISOString(), files });

  return (
    <>
      <h1>Create your data</h1>
      <p className="lead">
        Circadian adds a few small files to {repository}: an empty task list, and a page of instructions that
        tells Claude how to file your voice notes.
      </p>
      {error && !ready ? (
        <p className="form-error" role="alert">
          {error}{' '}
          <button type="button" className="link" onClick={retry}>
            Try again
          </button>
        </p>
      ) : !ready || pending > 0 ? (
        <p className="status-line">
          <Loader size={22} day={weekdayOf(today)} label="Working" />{' '}
          {ready ? 'Writing to your repository…' : 'Looking at your repository…'}
        </p>
      ) : upToDate ? (
        <p className="status-line">
          <Arc size={22} day={weekdayOf(today)} /> <strong>Your repository is ready.</strong>
        </p>
      ) : (
        <div className="status-line">
          <p>
            {view.meta
              ? 'Found your Circadian data. The instructions for Claude have been improved since they were written.'
              : 'Nothing has been written yet.'}
          </p>
          <button type="button" className="btn btn-primary" onClick={write}>
            {view.meta ? 'Update the instructions' : 'Set up my repository'}
          </button>
        </div>
      )}
    </>
  );
}
