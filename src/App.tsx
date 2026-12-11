import { useCallback, useState } from 'react';
import { AppProvider, useApp } from './app/context';
import { navigate, parseRoute, useHash, type Route } from './app/router';
import {
  clearSession,
  loadSession,
  loadSetupStep,
  saveSession,
  saveSetupStep,
  type Session,
} from './app/session';
import { useClock } from './app/theme';
import { weekIdOf } from './domain/dates';
import { CapturesPage } from './ui/CapturesPage';
import { ProjectPage, ProjectsPage } from './ui/ProjectPages';
import { SearchPage } from './ui/Search';
import { SettingsPage } from './ui/SettingsPage';
import { Connect, Setup } from './ui/Setup';
import { Shell } from './ui/Shell';
import { WeekPage } from './ui/WeekPage';

function Screen({ route }: { route: Route }) {
  const { today } = useApp();
  switch (route.name) {
    case 'week':
      return (
        <WeekPage week={route.week === 'current' ? weekIdOf(today) : route.week} taskId={route.taskId} />
      );
    case 'captures':
      return <CapturesPage />;
    case 'search':
      return <SearchPage query={route.q} />;
    case 'projects':
      return <ProjectsPage />;
    case 'project':
      return <ProjectPage id={route.id} />;
    default:
      return <SettingsPage />;
  }
}

export function App() {
  const clock = useClock();
  const route = parseRoute(useHash());
  const [session, setSession] = useState<Session | null>(loadSession);
  const [setupStep, setSetupStepState] = useState(loadSetupStep);

  const setSetupStep = (step: number | 'done') => {
    saveSetupStep(step);
    setSetupStepState(step);
  };

  const signOut = useCallback(() => {
    clearSession();
    setSession(null);
    setSetupStepState(1);
    navigate({ name: 'week', week: 'current' });
  }, []);

  const replaceSession = useCallback((next: Session) => {
    saveSession(next);
    setSession(next);
  }, []);

  if (!session) {
    return (
      <Connect
        onSession={(next, setupDone) => {
          saveSession(next);
          setSetupStep(setupDone ? 'done' : 2);
          setSession(next);
        }}
      />
    );
  }

  const inSetup = setupStep !== 'done' || route.name === 'setup';
  return (
    <AppProvider
      session={session}
      today={clock.today}
      theme={clock.theme}
      setTheme={clock.setTheme}
      signOut={signOut}
      replaceSession={replaceSession}
    >
      {inSetup ? (
        <Setup
          step={setupStep === 'done' ? 2 : setupStep}
          onStep={(step) => setSetupStep(step)}
          onDone={() => {
            setSetupStep('done');
            navigate({ name: 'week', week: 'current' });
          }}
        />
      ) : (
        <Shell route={route}>
          <Screen route={route} />
        </Shell>
      )}
    </AppProvider>
  );
}
