/** Every voice note, word for word, newest first. */
import { useEffect, useState } from 'react';
import { useApp, useData } from '../app/context';
import { formatStamp } from '../domain/dates';
import { paths } from '../domain/workspace';
import { Empty, PageError, PageHeader, PageLoading } from './kit';

const PAGE = 3;

/** The months that have a capture file, newest first. */
function useCaptureMonths(): string[] | null {
  const { store } = useApp();
  const [months, setMonths] = useState<string[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    store
      .list('captures/')
      .then(
        (files) =>
          !cancelled &&
          setMonths(
            files
              .map((file) => file.slice(9, 16))
              .filter((m) => /^\d{4}-\d{2}$/.test(m))
              .sort()
              .reverse(),
          ),
      )
      .catch(() => !cancelled && setMonths([]));
    return () => {
      cancelled = true;
    };
  }, [store]);
  return months;
}

export function LogPage() {
  const months = useCaptureMonths();
  const [count, setCount] = useState(PAGE);
  const shownMonths = (months ?? []).slice(0, count);
  const data = useData(shownMonths.map(paths.captures));

  if (!months || !data.ready)
    return data.error ? <PageError message={data.error} onRetry={data.retry} /> : <PageLoading />;

  const formatMonth = (month: string) =>
    new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
      new Date(`${month}-01T00:00:00Z`),
    );

  return (
    <>
      <PageHeader title="Capture log" sub="Every voice note, exactly as you said it." />
      {months.length === 0 && (
        <Empty title="No voice notes yet">Start a message to Claude with “Circadian”.</Empty>
      )}
      {shownMonths.map((month) => (
        <section key={month} className="log-month">
          <h2>{formatMonth(month)}</h2>
          {[...data.view.captures(month)]
            .sort((a, b) => b.at.localeCompare(a.at))
            .map((capture) => (
              <article key={capture.id} className="quote">
                <p className="muted small">{formatStamp(capture.at)}</p>
                <p>“{capture.text}”</p>
              </article>
            ))}
        </section>
      ))}
      {months.length > count && (
        <button type="button" className="btn" onClick={() => setCount(count + PAGE)}>
          Show older
        </button>
      )}
    </>
  );
}
