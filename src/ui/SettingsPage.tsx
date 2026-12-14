import { useState } from 'react';
import { useApp, useEngine } from '../app/context';
import { href } from '../app/router';
import { connectionCode, DEMO_KEY, repositoryName } from '../app/session';
import type { ThemeChoice } from '../app/theme';
import { askForUpdate, VERSION } from '../app/update';
import {
  AgentsGuide,
  CalendarsEditor,
  ClaudeInstruction,
  InstallGuide,
  ProjectsEditor,
  RepositoryFiles,
  VoiceNoteGuide,
} from './Editors';
import { CopyButton, PageHeader, Segmented } from './kit';
import { TokenSettings } from './TokenForm';

const THEMES: readonly { value: ThemeChoice; label: string }[] = [
  { value: 'auto', label: 'Light by day, dark at dusk' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

export function SettingsPage() {
  const { session, theme, setTheme, signOut } = useApp();
  const { pending } = useEngine();
  const demo = session.mode === 'demo';

  const leave = () => {
    if (
      pending > 0 &&
      !window.confirm(
        `${pending} ${pending === 1 ? 'change has' : 'changes have'} not been saved yet. Leave anyway?`,
      )
    )
      return;
    signOut();
  };

  return (
    <>
      <PageHeader title="Settings" />

      <section className="settings">
        <h2>Your data</h2>
        {demo ? (
          <p>You are looking at sample data that lives only in this browser.</p>
        ) : (
          <p>
            Connected to <strong>{repositoryName(session)}</strong>, a private repository. Only you and the
            apps you allow can read it.
          </p>
        )}
        <RepositoryFiles quietWhenReady />
        <div className="actions">
          <button type="button" className="btn" onClick={leave}>
            {demo ? 'Connect my own repository' : 'Disconnect this browser'}
          </button>
          {demo && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                localStorage.removeItem(DEMO_KEY);
                signOut();
              }}
            >
              Clear the sample data
            </button>
          )}
          {!demo && (
            <a className="btn" href={href({ name: 'setup' })}>
              Run setup again
            </a>
          )}
        </div>
      </section>

      {session.mode === 'github' && (
        <section className="settings">
          <h2>Use Circadian on another device</h2>
          <p>
            Your phone or another computer needs the same connection. Copy the code here, open Circadian on
            the other device, and paste it on the first screen. That is the whole setup there.
          </p>
          <p className="muted">
            The code contains your access token, so treat it like a password and paste it only into Circadian.
            With a Mac and an iPhone on the same Apple account, you can usually copy here and paste straight
            on the phone.
          </p>
          <div className="actions">
            <CopyButton text={connectionCode(session)} label="Copy connection code" />
          </div>
        </section>
      )}

      {!demo && (
        <section className="settings">
          <h2>Access token</h2>
          <TokenSettings />
        </section>
      )}

      <section className="settings">
        <h2>Claude Projects</h2>
        <p className="muted">
          Use the same names as your projects in Claude. Renaming here keeps everything filed under the
          project.
        </p>
        <ProjectsEditor />
      </section>

      <section className="settings">
        <h2>Claude</h2>
        <ClaudeInstruction />
      </section>

      <section className="settings">
        <h2>Voice notes</h2>
        <VoiceNoteGuide />
      </section>

      <section className="settings">
        <h2>A backlog for your agents</h2>
        <AgentsGuide />
      </section>

      <section className="settings">
        <h2>Calendars</h2>
        <CalendarsEditor />
      </section>

      <section className="settings">
        <h2>Appearance</h2>
        <Segmented label="Theme" value={theme} options={THEMES} onChange={setTheme} />
      </section>

      <section className="settings" id="install">
        <h2>Put Circadian on your Home Screen</h2>
        <InstallGuide />
      </section>

      <section className="settings">
        <h2>Version</h2>
        <VersionLine />
      </section>
    </>
  );
}

/**
 * Which copy of the app this is. Circadian fetches new versions by itself, so this is for the day
 * something looks out of date: it says what is running, and can ask for a newer one on the spot.
 */
function VersionLine() {
  const [state, setState] = useState<'idle' | 'asking' | 'latest' | 'found' | 'offline'>('idle');
  const ask = () => {
    setState('asking');
    askForUpdate()
      .then((found) => setState(found ? 'found' : 'latest'))
      .catch(() => setState('offline'));
  };
  return (
    <>
      <p className="muted">
        This is version {VERSION}. Circadian updates itself when you open it or come back to it.
      </p>
      <div className="actions">
        <button type="button" className="btn btn-sm" onClick={ask} disabled={state === 'asking'}>
          Check for a newer version
        </button>
        <span className="muted small" role="status">
          {state === 'asking' && 'Checking.'}
          {state === 'latest' && 'This is the newest version.'}
          {state === 'found' && 'Found one. The page will reload in a moment.'}
          {state === 'offline' && 'Could not check. Are you online?'}
        </span>
      </div>
    </>
  );
}
