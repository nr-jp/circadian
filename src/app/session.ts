/**
 * Who is using the app and where their data lives. Kept only in this browser.
 * This is the seam for real sign-in later: swap the pasted token for an OAuth session and nothing else moves.
 */
import { GitHubStore, type GitHubConfig } from '../data/githubStore';
import { LocalStore } from '../data/localStore';
import type { DocumentStore } from '../data/store';
import type { ISODate } from '../domain/dates';

export type GitHubSession = { mode: 'github' } & GitHubConfig & {
    /** The day the access token stops working. Null means it never does; absent means nobody said. */
    tokenExpires?: ISODate | null;
  };
export type Session = { mode: 'demo' } | GitHubSession;

const SESSION_KEY = 'circadian.session';
const SETUP_KEY = 'circadian.setup';
export const DEMO_KEY = 'circadian.demo';

export function loadSession(): Session | null {
  try {
    const saved = JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null') as Session | null;
    if (saved?.mode === 'demo') return saved;
    if (saved?.mode === 'github' && saved.owner && saved.repo && saved.token) return saved;
  } catch {
    // fall through
  }
  return null;
}

export function saveSession(session: Session): void {
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

export function clearSession(): void {
  localStorage.removeItem(SESSION_KEY);
  localStorage.removeItem(SETUP_KEY);
}

const CODE_PREFIX = 'circadian-';

/**
 * Everything another device needs to connect, as one line to copy across. There is no server to sign in to,
 * so this is how a phone picks up the connection made on a computer. It holds the access token, which makes
 * it as secret as a password.
 */
export function connectionCode(session: GitHubSession): string {
  const { owner, repo, branch, token, tokenExpires } = session;
  const json = JSON.stringify({ v: 1, owner, repo, branch, token, tokenExpires });
  const bytes = new TextEncoder().encode(json);
  const base64 = btoa(String.fromCharCode(...bytes));
  return CODE_PREFIX + base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Reads a connection code back. Null when the text is not one. */
export function readConnectionCode(text: string): GitHubSession | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith(CODE_PREFIX)) return null;
  try {
    const base64 = trimmed.slice(CODE_PREFIX.length).replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const data = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
    const text = (key: string) => (typeof data[key] === 'string' ? (data[key] as string).trim() : '');
    const [owner, repo, token] = [text('owner'), text('repo'), text('token')];
    if (data.v !== 1 || !owner || !repo || !token) return null;
    const expires = data.tokenExpires;
    const dated = typeof expires === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(expires);
    return {
      mode: 'github',
      owner,
      repo,
      branch: text('branch') || 'main',
      token,
      ...(dated ? { tokenExpires: expires } : expires === null ? { tokenExpires: null } : {}),
    };
  } catch {
    return null;
  }
}

/** Which setup step to resume at, or 'done'. */
export function loadSetupStep(): number | 'done' {
  const saved = localStorage.getItem(SETUP_KEY);
  return saved === 'done' ? 'done' : Number(saved) || 1;
}

export function saveSetupStep(step: number | 'done'): void {
  localStorage.setItem(SETUP_KEY, String(step));
}

export function storeFor(session: Session): DocumentStore {
  return session.mode === 'demo' ? new LocalStore(DEMO_KEY) : new GitHubStore(session);
}

export function repositoryName(session: Session): string {
  return session.mode === 'demo' ? 'sample data' : `${session.owner}/${session.repo}`;
}

export function queueKeyFor(session: Session): string {
  return `circadian.queue.${session.mode === 'demo' ? 'demo' : `${session.owner}/${session.repo}`}`;
}

/** Splits "owner/name" or a pasted github.com link into its parts. */
export function parseRepository(input: string): { owner: string; repo: string } | null {
  const match = input
    .trim()
    .replace(/\.git$/, '')
    .match(/(?:github\.com\/)?([\w.-]+)\/([\w.-]+)\/?$/);
  return match ? { owner: match[1]!, repo: match[2]! } : null;
}
