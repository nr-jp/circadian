/** Every voice note, word for word, newest first. Open one to see where it ended up. */
import { useState } from 'react';
import { useData } from '../app/context';
import { useCaptureMonths, useRecentWeeks } from '../app/hooks';
import { formatStamp } from '../domain/dates';
import { captureOutcomes } from '../domain/selectors';
import { paths } from '../domain/workspace';
import { Empty, PageError, PageHeader, PageLoading } from './kit';
import { ExternalLink, OutcomeList } from './Outcomes';

const PAGE = 3;

export function LogPage() {
  const months = useCaptureMonths();
  const weeks = useRecentWeeks();
  const [count, setCount] = useState(PAGE);
  const [open, setOpen] = useState<string | null>(null);
  const shownMonths = (months ?? []).slice(0, count);
  const data = useData([
    ...shownMonths.map(paths.captures),
    paths.inbox,
    paths.entries,
    paths.links,
    paths.projects,
    ...(weeks ?? []).map(paths.week),
  ]);

  if (!months || !weeks || !data.ready)
    return data.error ? <PageError message={data.error} onRetry={data.retry} /> : <PageLoading />;

  const formatMonth = (month: string) =>
    new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
      new Date(`${month}-01T00:00:00Z`),
    );

  return (
    <>
      <PageHeader
        title="Capture log"
        sub="Every voice note, exactly as you said it. Open one to see where it went."
      />
      {months.length === 0 && (
        <Empty title="No voice notes yet">Start a message to Claude with “Circadian”.</Empty>
      )}
      {shownMonths.map((month) => (
        <section key={month} className="log-month">
          <h2>{formatMonth(month)}</h2>
          {[...data.view.captures(month)]
            .sort((a, b) => b.at.localeCompare(a.at))
            .map((capture) => {
              const isOpen = open === capture.id;
              const outcomes = isOpen ? captureOutcomes(data.view, capture.id, weeks) : [];
              return (
                <article key={capture.id} className={`voice ${isOpen ? 'voice-open' : ''}`}>
                  <button
                    type="button"
                    className="voice-head"
                    aria-expanded={isOpen}
                    onClick={() => setOpen(isOpen ? null : capture.id)}
                  >
                    <span className="muted small">{formatStamp(capture.at)}</span>
                    <span>“{capture.text}”</span>
                    <span className="muted small">
                      {isOpen ? 'Hide where it went' : 'Show where it went'}
                    </span>
                  </button>
                  {isOpen && (
                    <div className="voice-body">
                      {outcomes.length ? (
                        <OutcomeList outcomes={outcomes} view={data.view} />
                      ) : (
                        <p className="muted small pad">
                          Nothing filed from this note in the last two months.
                        </p>
                      )}
                      {capture.conversationUrl && (
                        <p className="pad small">
                          <ExternalLink url={capture.conversationUrl}>
                            Open the conversation in Claude
                          </ExternalLink>
                        </p>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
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
