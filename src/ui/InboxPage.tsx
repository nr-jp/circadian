/** Notes Claude has filed with a best guess. The person says yes, or puts them where they belong. */
import { useState } from 'react';
import { confirmInbox } from '../app/actions';
import { useApp, useData, useDispatch } from '../app/context';
import { useRecentWeeks } from '../app/hooks';
import { addDays, formatShort, formatStamp, monthOf, weekdayOf, weekIdOf } from '../domain/dates';
import { entryTypes, type Capture, type InboxItem } from '../domain/schema';
import { captureOutcomes, projectName } from '../domain/selectors';
import { paths } from '../domain/workspace';
import { Chip, Empty, NO_AUTOFILL, PageError, PageHeader, PageLoading } from './kit';
import { ExternalLink, OutcomeList, TYPE_LABEL } from './Outcomes';

type Edit = Partial<Pick<InboxItem, 'projectId' | 'day' | 'type'>>;

export function InboxPage() {
  const { today } = useApp();
  const dispatch = useDispatch();
  const currentWeek = weekIdOf(today);
  const weeks = useRecentWeeks();
  const data = useData([
    paths.inbox,
    paths.projects,
    paths.entries,
    paths.links,
    ...(weeks ?? []).map(paths.week),
  ]);
  const items = data.view.inbox;
  const months = [
    ...new Set(items.filter((i) => i.captureId && i.createdAt).map((i) => monthOf(i.createdAt.slice(0, 10)))),
  ];
  const captures = useData(months.map(paths.captures));
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [open, setOpen] = useState<string | null>(null);

  if (!weeks || !data.ready)
    return data.error ? <PageError message={data.error} onRetry={data.retry} /> : <PageLoading />;

  const edit = (id: string, patch: Edit) => setEdits({ ...edits, [id]: { ...edits[id], ...patch } });
  const allCaptures = months.flatMap((month) => captures.view.captures(month));
  const projects = data.view.projects.filter((p) => !p.archived);

  // One box per voice note, holding everything that came out of it.
  const groups = new Map<string, { capture?: Capture; items: InboxItem[] }>();
  for (const item of items) {
    const key = item.captureId ?? '';
    const group = groups.get(key) ?? { capture: allCaptures.find((c) => c.id === item.captureId), items: [] };
    group.items.push(item);
    groups.set(key, group);
  }

  return (
    <>
      <PageHeader
        title="Inbox"
        sub={
          items.length
            ? `${items.length} ${items.length === 1 ? 'note' : 'notes'} waiting for a yes`
            : 'Nothing waiting'
        }
      >
        {items.length > 1 && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => items.forEach((item) => confirmInbox(dispatch, item, currentWeek, edits[item.id]))}
          >
            Confirm all
          </button>
        )}
      </PageHeader>

      {items.length === 0 && (
        <Empty title="All filed">
          Start a message to Claude with “Circadian” and what you say lands here for a yes.
        </Empty>
      )}

      {[...groups.entries()].map(([key, group]) => {
        const filed = key
          ? captureOutcomes(data.view, key, weeks).filter((outcome) => outcome.kind !== 'pending')
          : [];
        return (
          <section
            key={key || 'none'}
            className="voice voice-open"
            aria-label={group.capture ? 'Voice note' : 'Without a voice note'}
          >
            <div className="voice-head">
              {group.capture ? (
                <>
                  <span className="muted small">Voice note in Claude, {formatStamp(group.capture.at)}</span>
                  <span>“{group.capture.text}”</span>
                  {group.capture.conversationUrl && (
                    <ExternalLink className="small" url={group.capture.conversationUrl}>
                      Open the conversation in Claude
                    </ExternalLink>
                  )}
                </>
              ) : (
                <span className="muted small">
                  {key ? 'From a voice note' : 'Added without a voice note'}
                </span>
              )}
            </div>
            <div className="voice-body">
              {group.items.map((original) => {
                const item: InboxItem = { ...original, ...edits[original.id] };
                const project = projectName(data.view, item.projectId);
                const isOpen = open === item.id;
                return (
                  <article key={item.id} className="inbox-item">
                    <div className="inbox-head">
                      <Chip>{TYPE_LABEL[item.type]}</Chip>
                      <span>{item.text}</span>
                    </div>
                    <div className="inbox-guess">
                      <p className="muted small">
                        Best guess: <strong>{project ?? 'No Claude Project'}</strong>
                        {item.type === 'task' && (
                          <>
                            , {item.day ? <i className={`dot day-${weekdayOf(item.day)}`} /> : null}
                            {item.day ? formatShort(item.day) : 'Unsorted'}
                          </>
                        )}
                      </p>
                      <button
                        type="button"
                        className={`btn ${isOpen ? 'btn-on' : ''}`}
                        aria-expanded={isOpen}
                        onClick={() => setOpen(isOpen ? null : item.id)}
                      >
                        Reassign
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => confirmInbox(dispatch, original, currentWeek, edits[item.id])}
                      >
                        Confirm
                      </button>
                    </div>
                    {isOpen && (
                      <div className="inbox-edit">
                        <p className="muted small">Move to which Claude Project?</p>
                        <div className="options">
                          {projects.map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              className={`opt ${item.projectId === p.id ? 'opt-today' : ''}`}
                              aria-pressed={item.projectId === p.id}
                              onClick={() => edit(item.id, { projectId: p.id })}
                            >
                              {p.name}
                            </button>
                          ))}
                          <button
                            type="button"
                            className={`opt ${item.projectId === null ? 'opt-today' : ''}`}
                            aria-pressed={item.projectId === null}
                            onClick={() => edit(item.id, { projectId: null })}
                          >
                            None
                          </button>
                        </div>
                        <p className="muted small">What is it?</p>
                        <div className="options">
                          {entryTypes.map((type) => (
                            <button
                              key={type}
                              type="button"
                              className={`opt ${item.type === type ? 'opt-on' : ''}`}
                              aria-pressed={item.type === type}
                              onClick={() => edit(item.id, { type })}
                            >
                              {TYPE_LABEL[type]}
                            </button>
                          ))}
                        </div>
                        {item.type === 'task' && (
                          <>
                            <p className="muted small">Which day?</p>
                            <div className="options">
                              <button
                                type="button"
                                className={`opt ${item.day === null ? 'opt-on' : ''}`}
                                onClick={() => edit(item.id, { day: null })}
                              >
                                Unsorted
                              </button>
                              <button
                                type="button"
                                className={`opt ${item.day === today ? 'opt-on' : ''}`}
                                onClick={() => edit(item.id, { day: today })}
                              >
                                Today
                              </button>
                              <button
                                type="button"
                                className={`opt ${item.day === addDays(today, 1) ? 'opt-on' : ''}`}
                                onClick={() => edit(item.id, { day: addDays(today, 1) })}
                              >
                                Tomorrow
                              </button>
                              <label className="opt opt-date">
                                Pick a date
                                <input
                                  type="date"
                                  value={item.day ?? ''}
                                  onChange={(event) => edit(item.id, { day: event.target.value || null })}
                                  {...NO_AUTOFILL}
                                />
                              </label>
                            </div>
                          </>
                        )}
                        <button
                          type="button"
                          className="btn"
                          onClick={() => dispatch({ type: 'inbox.dismiss', id: item.id })}
                        >
                          Remove from inbox
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
              {filed.length > 0 && (
                <div className="voice-filed">
                  <h3>Already filed from this note</h3>
                  <OutcomeList outcomes={filed} view={data.view} />
                </div>
              )}
            </div>
          </section>
        );
      })}
    </>
  );
}
