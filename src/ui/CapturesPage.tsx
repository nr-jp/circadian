/**
 * Everything you have said to Claude, newest first.
 * Notes with something still waiting for a yes sit on top; the rest are sorted and open to show where they went.
 */
import { useState } from 'react';
import { confirmInbox } from '../app/actions';
import { useApp, useData, useDispatch } from '../app/context';
import { useCaptureMonths, useRecentWeeks } from '../app/hooks';
import {
  addDays,
  formatShort,
  formatStamp,
  monthOf,
  today as dateOf,
  weekdayOf,
  weekIdOf,
  type Weekday,
  type WeekId,
} from '../domain/dates';
import { entryTypes, type Capture, type InboxItem } from '../domain/schema';
import { captureOutcomes, projectName, type Outcome } from '../domain/selectors';
import { paths, type Workspace } from '../domain/workspace';
import { Arc } from './Arc';
import { Chip, Empty, NO_AUTOFILL, PageError, PageHeader, PageLoading, Rename, useTodayIndex } from './kit';
import { ExternalLink, OutcomeList, TYPE_LABEL } from './Outcomes';

/** Changes made to a best guess before confirming. `assignee: null` means the person takes it themselves. */
type Edit = Partial<Pick<InboxItem, 'projectId' | 'day' | 'type' | 'text'>> & { assignee?: string | null };
const PAGE = 3;

interface Group {
  key: string;
  capture?: Capture;
  pending: InboxItem[];
  filed: Outcome[];
}

/** The weekday a note was said on, which is the colour its box wears. */
const dayOf = (capture: Capture | undefined, fallback: Weekday): Weekday => {
  const time = capture ? new Date(capture.at) : null;
  return time && !Number.isNaN(time.getTime()) ? weekdayOf(dateOf(time)) : fallback;
};

export function CapturesPage() {
  const { today } = useApp();
  const dispatch = useDispatch();
  const todayIndex = useTodayIndex();
  const currentWeek = weekIdOf(today);
  const months = useCaptureMonths();
  const listed = useRecentWeeks();
  // A yes can file a task in a week that had no file when this page opened. Those weeks are read too,
  // so what was just confirmed shows under its note straight away.
  const [filedIn, setFiledIn] = useState<WeekId[]>([]);
  const weeks = listed && [...new Set([...listed, ...filedIn])];
  const [count, setCount] = useState(PAGE);
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [opened, setOpened] = useState<string | null>(null);

  const data = useData([
    paths.inbox,
    paths.projects,
    paths.agents,
    paths.entries,
    paths.links,
    ...(weeks ?? []).map(paths.week),
  ]);
  const inbox = data.view.inbox;
  // Load the newest months, plus any older month that still has something waiting.
  const waitingMonths = inbox
    .filter((item) => item.captureId && item.createdAt)
    .map((item) => monthOf(item.createdAt.slice(0, 10)));
  const shownMonths = [...new Set([...(months ?? []).slice(0, count), ...waitingMonths])].sort().reverse();
  const captures = useData(shownMonths.map(paths.captures));

  if (!months || !weeks || !data.ready || !captures.ready) {
    const error = data.error ?? captures.error;
    return error ? (
      <PageError message={error} onRetry={data.error ? data.retry : captures.retry} />
    ) : (
      <PageLoading />
    );
  }

  const view = data.view;
  const all = shownMonths.flatMap((month) => view.captures(month)).sort((a, b) => b.at.localeCompare(a.at));
  const known = new Set(all.map((capture) => capture.id));
  const groups: Group[] = all.map((capture) => {
    const outcomes = captureOutcomes(view, capture.id, weeks);
    return {
      key: capture.id,
      capture,
      pending: outcomes.flatMap((outcome) => (outcome.kind === 'pending' ? [outcome.item] : [])),
      filed: outcomes.filter((outcome) => outcome.kind !== 'pending'),
    };
  });
  const loose = inbox.filter((item) => !item.captureId || !known.has(item.captureId));
  if (loose.length) groups.unshift({ key: '', pending: loose, filed: [] });

  const waiting = groups.filter((group) => group.pending.length > 0);
  const sorted = groups.filter((group) => group.pending.length === 0);
  const edit = (id: string, patch: Edit) => setEdits({ ...edits, [id]: { ...edits[id], ...patch } });
  const confirm = (items: InboxItem[]) => {
    const into = items.map((item) => confirmInbox(dispatch, item, currentWeek, edits[item.id]));
    setFiledIn((before) => [...new Set([...before, ...into])]);
  };

  return (
    <>
      <PageHeader
        title="Captures"
        sub={
          inbox.length
            ? `${inbox.length} ${inbox.length === 1 ? 'thing needs' : 'things need'} a yes. Everything else is sorted.`
            : 'Everything you have said is sorted.'
        }
      >
        {inbox.length > 1 && (
          <button type="button" className="btn btn-primary" onClick={() => confirm(inbox)}>
            Confirm all {inbox.length}
          </button>
        )}
      </PageHeader>

      {groups.length === 0 && (
        <Empty title="Nothing captured yet">
          Start a message to Claude with “Circadian” and what you say lands here.
        </Empty>
      )}

      {waiting.length > 0 && (
        <section className="capture-section" aria-label="Needs a yes">
          <h2 className="section-title">
            <span className="section-badge">{inbox.length}</span> Needs a yes
          </h2>
          {waiting.map((group) => {
            const day = dayOf(group.capture, todayIndex);
            const total = group.pending.length + group.filed.length;
            return (
              <article key={group.key || 'loose'} className={`voice voice-waiting day-${day}`}>
                <div className="voice-head">
                  <Arc size={26} day={day} progress={group.filed.length / total} weight={18} />
                  <div className="voice-words">
                    {group.capture ? (
                      <>
                        <span className="muted small">Voice note, {formatStamp(group.capture.at)}</span>
                        <span>“{group.capture.text}”</span>
                        {group.capture.conversationUrl && (
                          <ExternalLink className="small" url={group.capture.conversationUrl}>
                            Open the conversation in Claude
                          </ExternalLink>
                        )}
                      </>
                    ) : (
                      <span>Added without a voice note</span>
                    )}
                  </div>
                  <span className="pill">{group.pending.length} to confirm</span>
                </div>
                <div className="voice-body">
                  {group.pending.map((original) => (
                    <PendingItem
                      key={original.id}
                      original={original}
                      edit={edits[original.id]}
                      view={view}
                      today={today}
                      open={editing === original.id}
                      onToggle={() => setEditing(editing === original.id ? null : original.id)}
                      onEdit={(patch) => edit(original.id, patch)}
                      onConfirm={() => confirm([original])}
                      onDismiss={() => dispatch({ type: 'inbox.dismiss', id: original.id })}
                    />
                  ))}
                  {group.filed.length > 0 && (
                    <div className="voice-filed">
                      <h3>Already sorted from this note</h3>
                      <OutcomeList outcomes={group.filed} view={view} />
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </section>
      )}

      {sorted.length > 0 && (
        <section className="capture-section" aria-label="Sorted">
          <h2 className="section-title">Sorted</h2>
          {sorted.map((group) => {
            const capture = group.capture!;
            const isOpen = opened === capture.id;
            const day = dayOf(capture, todayIndex);
            return (
              <article key={capture.id} className={`voice ${isOpen ? 'voice-open' : ''}`}>
                <button
                  type="button"
                  className="voice-head"
                  aria-expanded={isOpen}
                  onClick={() => setOpened(isOpen ? null : capture.id)}
                >
                  <Arc size={26} day={day} progress={1} weight={18} />
                  <span className="voice-words">
                    <span className="muted small">Voice note, {formatStamp(capture.at)}</span>
                    <span>“{capture.text}”</span>
                  </span>
                  <span className="muted small voice-toggle">
                    {group.filed.length ? `${group.filed.length} sorted` : 'Nothing filed'}.{' '}
                    {isOpen ? 'Hide' : 'Show'}
                  </span>
                </button>
                {isOpen && (
                  <div className="voice-body">
                    {group.filed.length ? (
                      <OutcomeList outcomes={group.filed} view={view} />
                    ) : (
                      <p className="muted small pad">
                        Nothing from this note is in the last two months of your weeks.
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
          {months.length > count && (
            <button type="button" className="btn" onClick={() => setCount(count + PAGE)}>
              Show older
            </button>
          )}
        </section>
      )}
    </>
  );
}

interface PendingProps {
  original: InboxItem;
  edit?: Edit;
  view: Workspace;
  today: string;
  open: boolean;
  onToggle: () => void;
  onEdit: (patch: Edit) => void;
  onConfirm: () => void;
  onDismiss: () => void;
}

function PendingItem({
  original,
  edit,
  view,
  today,
  open,
  onToggle,
  onEdit,
  onConfirm,
  onDismiss,
}: PendingProps) {
  const { assignee: chosen, text: reworded, ...rest } = edit ?? {};
  const item: InboxItem = {
    ...original,
    ...rest,
    // Cleared words fall back to what Claude wrote, so an item never ends up with no name.
    text: reworded?.trim() ? reworded : original.text,
    assignee: chosen === null ? undefined : (chosen ?? original.assignee),
  };
  const project = projectName(view, item.projectId);
  const projects = view.projects.filter((p) => !p.archived);
  const agent = view.agents.find((a) => a.id === item.assignee);
  const tomorrow = addDays(today, 1);
  const choice = (on: boolean, strong = false) => `opt ${on ? (strong ? 'opt-today' : 'opt-on') : ''}`;
  return (
    <article className="inbox-item">
      <div className="inbox-head">
        <Chip>{TYPE_LABEL[item.type]}</Chip>
        <Rename
          value={item.text}
          label="What it says"
          className="inbox-name"
          onSave={(text) => onEdit({ text })}
        />
      </div>
      <div className="inbox-guess">
        <p className="muted small">
          Best guess: <strong>{project ?? 'No Claude Project'}</strong>
          {item.type === 'task' && (
            <>
              , {item.day ? <i className={`dot day-${weekdayOf(item.day)}`} /> : null}
              {item.day ? formatShort(item.day) : 'Unsorted'}
              {agent && <>, for {agent.name}</>}
            </>
          )}
        </p>
        <button
          type="button"
          className={`btn ${open ? 'btn-on' : ''}`}
          aria-expanded={open}
          onClick={onToggle}
        >
          Change
        </button>
        <button type="button" className="btn btn-primary" onClick={onConfirm}>
          Confirm
        </button>
      </div>
      {open && (
        <div className="inbox-edit">
          <label className="muted small" htmlFor={`say-${original.id}`}>
            What should it say?
          </label>
          <input
            id={`say-${original.id}`}
            className="inbox-say"
            value={reworded ?? original.text}
            onChange={(event) => onEdit({ text: event.target.value })}
            enterKeyHint="done"
            {...NO_AUTOFILL}
          />
          <p className="muted small">Which Claude Project?</p>
          <div className="options">
            {projects.map((p) => (
              <button
                key={p.id}
                type="button"
                className={choice(item.projectId === p.id, true)}
                aria-pressed={item.projectId === p.id}
                onClick={() => onEdit({ projectId: p.id })}
              >
                {p.name}
              </button>
            ))}
            <button
              type="button"
              className={choice(item.projectId === null, true)}
              aria-pressed={item.projectId === null}
              onClick={() => onEdit({ projectId: null })}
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
                className={choice(item.type === type)}
                aria-pressed={item.type === type}
                onClick={() => onEdit({ type })}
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
                  className={choice(item.day === null)}
                  onClick={() => onEdit({ day: null })}
                >
                  Unsorted
                </button>
                <button
                  type="button"
                  className={choice(item.day === today)}
                  onClick={() => onEdit({ day: today })}
                >
                  Today
                </button>
                <button
                  type="button"
                  className={choice(item.day === tomorrow)}
                  onClick={() => onEdit({ day: tomorrow })}
                >
                  Tomorrow
                </button>
                <label className="opt opt-date">
                  Pick a date
                  <input
                    type="date"
                    value={item.day ?? ''}
                    onChange={(event) => onEdit({ day: event.target.value || null })}
                    {...NO_AUTOFILL}
                  />
                </label>
              </div>
              <p className="muted small">Who does it?</p>
              <div className="options">
                <button
                  type="button"
                  className={choice(!item.assignee)}
                  aria-pressed={!item.assignee}
                  onClick={() => onEdit({ assignee: null })}
                >
                  Me
                </button>
                {view.agents.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    className={choice(item.assignee === a.id)}
                    aria-pressed={item.assignee === a.id}
                    onClick={() => onEdit({ assignee: a.id })}
                  >
                    {a.name}
                  </button>
                ))}
              </div>
            </>
          )}
          <button type="button" className="btn" onClick={onDismiss}>
            Remove
          </button>
        </div>
      )}
    </article>
  );
}
