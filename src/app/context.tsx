/** Hands the engine, the session and the clock to every screen. */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import type { Command } from '../domain/commands';
import type { ISODate } from '../domain/dates';
import type { Workspace } from '../domain/workspace';
import { messageOf, type DocumentStore } from '../data/store';
import { Engine, type EngineSnapshot } from './engine';
import { holdUpdatesWhile } from './update';
import { queueKeyFor, storeFor, type Session } from './session';
import type { ThemeChoice } from './theme';

interface AppValue {
  session: Session;
  store: DocumentStore;
  engine: Engine;
  today: ISODate;
  theme: ThemeChoice;
  setTheme: (choice: ThemeChoice) => void;
  signOut: () => void;
  /** Swaps in changed connection details, such as a renewed access token, and keeps everything else. */
  replaceSession: (session: Session) => void;
}

const AppContext = createContext<AppValue | null>(null);

interface ProviderProps {
  session: Session;
  today: ISODate;
  theme: ThemeChoice;
  setTheme: (choice: ThemeChoice) => void;
  signOut: () => void;
  replaceSession: (session: Session) => void;
  children: ReactNode;
}

const REFRESH_MS = 60_000;

export function AppProvider({
  session,
  today,
  theme,
  setTheme,
  signOut,
  replaceSession,
  children,
}: ProviderProps) {
  const { store, engine } = useMemo(() => {
    const store = storeFor(session);
    return { store, engine: new Engine(store, { queueKey: queueKeyFor(session), storage: localStorage }) };
  }, [session]);

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') engine.refresh().catch(() => undefined);
    };
    const online = () => engine.retry();
    engine.start();
    // A new version of the app waits for the last change to be saved before it reloads the page.
    const release = holdUpdatesWhile(() => {
      const { sync, pending } = engine.getSnapshot();
      return sync === 'saving' || (pending > 0 && sync !== 'waiting' && sync !== 'error');
    });
    const timer = setInterval(refresh, REFRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('online', online);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('online', online);
      release();
      engine.dispose();
    };
  }, [engine]);

  const value = useMemo(
    () => ({ session, store, engine, today, theme, setTheme, signOut, replaceSession }),
    [session, store, engine, today, theme, setTheme, signOut, replaceSession],
  );
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppValue {
  const value = useContext(AppContext);
  if (!value) throw new Error('useApp must be used inside AppProvider');
  return value;
}

export function useEngine(): EngineSnapshot {
  const { engine } = useApp();
  return useSyncExternalStore(engine.subscribe, engine.getSnapshot);
}

export function useDispatch(): (command: Command) => void {
  const { engine } = useApp();
  return useCallback((command: Command) => engine.dispatch(command), [engine]);
}

export interface Data {
  view: Workspace;
  /** True once every requested file has been read. */
  ready: boolean;
  /** Set when the files could not be read at all. */
  error: string | null;
  retry: () => void;
}

/** Loads the given files and re-renders whenever they change. */
export function useData(paths: string[]): Data {
  const { engine } = useApp();
  const snapshot = useEngine();
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const key = paths.join('\n');

  useEffect(() => {
    let cancelled = false;
    setError(null);
    engine.ensure(key ? key.split('\n') : []).catch((reason: unknown) => {
      if (!cancelled) setError(messageOf(reason));
    });
    return () => {
      cancelled = true;
    };
  }, [engine, key, attempt]);

  return {
    view: snapshot.view,
    ready: paths.every((path) => snapshot.loaded.has(path)),
    error,
    retry: () => setAttempt((n) => n + 1),
  };
}
