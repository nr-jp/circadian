/** First-time setup in seven steps. It can be run again from Settings at any time. */
import { useState, type FormEvent, type ReactNode } from 'react';
import { useApp } from '../app/context';
import { DEMO_KEY, parseRepository, readConnectionCode, repositoryName, type Session } from '../app/session';
import { defaultExpiry, newTokenUrl, REMIND_DAYS, TOKEN_NAME } from '../app/token';
import { seedDemo } from '../data/demo';
import { GitHubStore, type GitHubConfig } from '../data/githubStore';
import { LocalStore } from '../data/localStore';
import { messageOf } from '../data/store';
import { today as todayDate, weekdayOf, type ISODate } from '../domain/dates';
import { paths } from '../domain/workspace';
import { Arc, Loader, Lockup } from './Arc';
import { NO_AUTOFILL } from './kit';
import { ExpiryField, readExpiry, type Expiry } from './TokenForm';
import {
  AgentsGuide,
  CalendarsEditor,
  ClaudeInstruction,
  ProjectsEditor,
  RepositoryFiles,
  VoiceNoteGuide,
} from './Editors';

const STEPS = [
  'Connect GitHub',
  'Create your data',
  'Connect Claude',
  'Match your Claude Projects',
  'Add calendars',
  'Voice notes',
  'A backlog for your agents',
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
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const today = todayDate();
  const day = weekdayOf(today);
  // The link below asks GitHub for a year, so that is the date offered until the person says otherwise.
  const [expiry, setExpiry] = useState<Expiry>({ date: defaultExpiry(today), never: false });

  const connect = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = parseRepository(repository);
    if (!parsed) return setError('Write the repository as owner/name, for example nick/circadian-data.');
    const expires = readExpiry(expiry, today);
    if ('error' in expires) return setError(expires.error);
    setBusy(true);
    setError(null);
    try {
      await open({ ...parsed, branch: 'main', token: token.trim() }, expires.value);
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setBusy(false);
    }
  };

  /** Checks the repository and token, then starts. A repository that already holds data skips the tour. */
  const open = async (config: GitHubConfig, tokenExpires: ISODate | null | undefined) => {
    const info = await new GitHubStore(config).describe();
    if (!info.private)
      throw new Error(
        'That repository is public, so anyone could read your tasks. Make it private on GitHub, then connect again.',
      );
    if (!info.canWrite)
      throw new Error(
        'The access token can read that repository but not write to it. On GitHub, open the token, find Contents under Permissions and change its Access to Read and write.',
      );
    const ready = { ...config, branch: info.defaultBranch || config.branch };
    const { docs } = await new GitHubStore(ready).read([paths.meta]);
    const alreadySetUp = docs[paths.meta] != null;
    onSession(
      { mode: 'github', ...ready, ...(tokenExpires === undefined ? {} : { tokenExpires }) },
      alreadySetUp,
    );
  };

  const connectWithCode = async (event: FormEvent) => {
    event.preventDefault();
    const carried = readConnectionCode(code);
    if (!carried)
      return setCodeError(
        'That is not a connection code. Copy it again from Settings in Circadian on your other device.',
      );
    setBusy(true);
    setCodeError(null);
    try {
      const { owner, repo, branch, token: carriedToken, tokenExpires } = carried;
      await open({ owner, repo, branch, token: carriedToken }, tokenExpires);
    } catch (reason) {
      setCodeError(messageOf(reason));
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

      <form className="form another-device" onSubmit={(event) => void connectWithCode(event)}>
        <h2>Already use Circadian on another device?</h2>
        <p>
          Open Settings there, copy the connection code, and paste it here. Nothing else to set up on this
          device.
        </p>
        <div className="another-device-row">
          <input
            type="password"
            aria-label="Connection code"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            placeholder="Paste the connection code"
            {...NO_AUTOFILL}
          />
          <button type="submit" className="btn btn-primary" disabled={busy || !code.trim()}>
            Connect
          </button>
        </div>
        {codeError && (
          <p className="form-error" role="alert">
            {codeError}
          </p>
        )}
      </form>

      <h2 className="first-time">First time? Three steps.</h2>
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
          <a href={newTokenUrl()} target="_blank" rel="noreferrer">
            Create an access token
          </a>
          . The link fills in the name, a one-year expiry and the permissions. On GitHub you do two things:
          <ul className="sub-steps">
            <li>
              Under <strong>Repository access</strong>, choose <strong>Only select repositories</strong> and
              pick circadian-data.
            </li>
            <li>
              Click <strong>Generate token</strong> and copy it. GitHub shows it only once.
            </li>
          </ul>
          <details className="by-hand">
            <summary>What the link fills in, if you set it up by hand</summary>
            <ul className="sub-steps">
              <li>
                <strong>Token name:</strong> {TOKEN_NAME}. It is only a label for you, so any name works.
              </li>
              <li>
                <strong>Expiration:</strong> choose <strong>Custom</strong> and pick a date one year from
                today. Circadian adds a task to your week {REMIND_DAYS} days before, so it does not run out on
                you. “No expiration” also works, but GitHub advises against it.
              </li>
              <li>
                <strong>Permissions:</strong> click <strong>Add permissions</strong> and tick{' '}
                <strong>Contents</strong>. It then appears in a list with an <strong>Access</strong> menu set
                to Read-only. Change that to <strong>Read and write</strong>. Do the same with{' '}
                <strong>Workflows</strong> if you want calendars.
              </li>
            </ul>
          </details>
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
        <ExpiryField value={expiry} today={today} onChange={setExpiry} />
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
          <h1>Leave a voice note</h1>
          <p className="lead">
            This is how things get into Circadian. You talk, Claude files it, you say yes.
          </p>
          <VoiceNoteGuide />
        </>
      )}
      {current === 7 && (
        <>
          <h1>A backlog for your agents</h1>
          <p className="lead">
            Claude is not the only one that can work from this list. Point your other agents at it too.
          </p>
          <AgentsGuide />
          <p className="muted">
            Want Circadian on your phone? <a href="#/settings">Settings</a> has the two-tap guide.
          </p>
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
  const { session } = useApp();
  return (
    <>
      <h1>Create your data</h1>
      <p className="lead">
        Circadian adds a few small files to {repositoryName(session)}: an empty task list, and a page of
        instructions that tells Claude how to file your voice notes.
      </p>
      <RepositoryFiles />
    </>
  );
}
