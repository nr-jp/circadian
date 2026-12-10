/** Keeps one "renew the access token" task in the week before the token expires. */
import { useEffect } from 'react';
import { useApp, useDispatch } from './context';
import { reminderCommands, retireCommand } from './token';

const NOTED_KEY = 'circadian.tokenReminder';

interface Noted {
  repository: string;
  expires: string;
}

function loadNoted(): Noted | null {
  try {
    return JSON.parse(localStorage.getItem(NOTED_KEY) ?? 'null') as Noted | null;
  } catch {
    return null;
  }
}

export function useTokenReminder(): void {
  const { session, today } = useApp();
  const dispatch = useDispatch();
  const repository = session.mode === 'github' ? `${session.owner}/${session.repo}` : null;
  const expires = session.mode === 'github' ? session.tokenExpires : undefined;

  useEffect(() => {
    // Sample data has no token, and an unknown expiry gives nothing to remind about.
    if (!repository || expires === undefined) return;
    const noted = loadNoted();
    const previous = noted?.repository === repository ? noted.expires : null;
    if (previous === (expires ?? '')) return;
    const at = new Date().toISOString();
    if (previous) dispatch(retireCommand(previous, at));
    if (expires) for (const command of reminderCommands(expires, today, at)) dispatch(command);
    localStorage.setItem(NOTED_KEY, JSON.stringify({ repository, expires: expires ?? '' } satisfies Noted));
  }, [repository, expires, today, dispatch]);
}
