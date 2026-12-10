/** The access token's expiry date, asked for at setup and kept up to date in Settings. */
import { useState, type FormEvent } from 'react';
import { useApp } from '../app/context';
import { REMIND_DAYS, TOKENS_URL } from '../app/token';
import { GitHubStore } from '../data/githubStore';
import { messageOf } from '../data/store';
import { formatDate, type ISODate } from '../domain/dates';

export interface Expiry {
  date: string;
  never: boolean;
}

/** The stored value for what the person entered, or an error to show them. */
export function readExpiry(expiry: Expiry, today: ISODate): { value: ISODate | null } | { error: string } {
  if (expiry.never) return { value: null };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(expiry.date))
    return { error: 'Say when the token expires, or tick “It never expires”.' };
  if (expiry.date < today) return { error: 'That date has passed. Use the expiry date GitHub shows.' };
  return { value: expiry.date };
}

export function ExpiryField({
  value,
  today,
  onChange,
}: {
  value: Expiry;
  today: ISODate;
  onChange: (value: Expiry) => void;
}) {
  return (
    <>
      <label>
        Token expires on
        <input
          type="date"
          value={value.never ? '' : value.date}
          min={today}
          disabled={value.never}
          required={!value.never}
          onChange={(event) => onChange({ ...value, date: event.target.value })}
        />
      </label>
      <label className="check-row">
        <input
          type="checkbox"
          checked={value.never}
          onChange={(event) => onChange({ ...value, never: event.target.checked })}
        />
        It never expires
      </label>
      <p className="form-hint">
        GitHub cannot tell this app the date, so it is asked for here. Circadian puts a task in your week{' '}
        {REMIND_DAYS} days before, so you can renew the token in time.
      </p>
    </>
  );
}

/** Settings: shows when the token runs out and takes a renewed one without setting anything else up again. */
export function TokenSettings() {
  const { session, today, replaceSession } = useApp();
  const known = session.mode === 'github' ? session.tokenExpires : undefined;
  const [token, setToken] = useState('');
  const [expiry, setExpiry] = useState<Expiry>({ date: known ?? '', never: known === null });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  if (session.mode !== 'github') return null;

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setSaved(false);
    const read = readExpiry(expiry, today);
    if ('error' in read) return setError(read.error);
    setBusy(true);
    setError(null);
    try {
      const next = { ...session, tokenExpires: read.value };
      const pasted = token.trim();
      if (pasted) {
        const info = await new GitHubStore({ ...session, token: pasted }).describe();
        if (!info.canWrite)
          throw new Error(
            'That token can read the repository but not write to it. It needs Contents: Read and write.',
          );
        next.token = pasted;
      }
      replaceSession(next);
      setToken('');
      setSaved(true);
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <p>
        {known === undefined
          ? 'Circadian does not know when your token expires. Add the date and it will remind you.'
          : known === null
            ? 'Your token is set to never expire.'
            : `Your token expires on ${formatDate(known)}. A task to renew it sits in your week ${REMIND_DAYS} days before.`}
      </p>
      <p className="muted">
        To renew, open{' '}
        <a href={TOKENS_URL} target="_blank" rel="noreferrer">
          your tokens on GitHub
        </a>
        , open the one for Circadian and click Regenerate token. Then paste the new token here. The token
        stays in this browser, so do this on each device you use.
      </p>
      <form className="form" onSubmit={(event) => void save(event)}>
        <label>
          New access token
          <input
            type="password"
            value={token}
            onChange={(event) => setToken(event.target.value)}
            placeholder="Leave empty to keep the one in use"
            autoComplete="off"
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
            Save
          </button>
          {saved && (
            <span className="muted" role="status">
              Saved.
            </span>
          )}
        </div>
      </form>
    </>
  );
}
