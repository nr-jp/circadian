/** One task: rename it, move it, make it repeat, comment on it. Opens beside the week on wide screens. */
import { useEffect, useState, type FormEvent } from 'react';
import { assign, comment, dropTask, moveTask, setDone, setRepeat } from '../app/actions';
import { useApp, useData, useDispatch } from '../app/context';
import { href, navigate } from '../app/router';
import {
  addDays,
  formatLong,
  formatStamp,
  monthOf,
  shiftWeek,
  weekdayOf,
  WEEKDAY_NAMES,
  type ISODate,
  type WeekId,
} from '../domain/dates';
import { bucket } from '../domain/commands';
import { newId } from '../domain/ids';
import { blocks, tidy, withDots, type Item } from '../domain/lists';
import { DEFAULT_RULE, describeRule, movedRule, nextOccurrence } from '../domain/recurrence';
import type { RepeatRule, Task } from '../domain/schema';
import { dayRows, findTask, recurringFor } from '../domain/selectors';
import { paths } from '../domain/workspace';
import { Arc } from './Arc';
import { HandOffButton } from './HandOff';
import { AgentSelect, Chip, NO_AUTOFILL, ProjectSelect, Segmented } from './kit';
import { ListArea } from './ListArea';

export function TaskPanel({ week, taskId }: { week: WeekId; taskId: string }) {
  const { today } = useApp();
  const dispatch = useDispatch();
  const { view, ready } = useData([paths.week(week), paths.recurring, paths.projects, paths.agents]);
  const task = ready ? findTask(view, week, taskId) : undefined;
  const captureMonth = task?.captureId && task.createdAt ? monthOf(task.createdAt.slice(0, 10)) : null;
  const captures = useData(captureMonth ? [paths.captures(captureMonth)] : []);
  const capture = captureMonth
    ? captures.view.captures(captureMonth).find((c) => c.id === task?.captureId)
    : undefined;
  const close = href({ name: 'week', week });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' &&
        !(
          event.target instanceof HTMLInputElement ||
          event.target instanceof HTMLTextAreaElement ||
          (event.target instanceof HTMLElement && event.target.isContentEditable)
        )
      )
        navigate({ name: 'week', week });
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [week]);

  if (!ready) return null;
  if (!task) {
    return (
      <aside className="panel" aria-label="Task">
        <div className="panel-top">
          <a className="btn btn-sm panel-back" href={close}>
            <span aria-hidden="true">‹</span> Back to week
          </a>
        </div>
        <p className="muted">This task is no longer in this week. It may have been moved.</p>
      </aside>
    );
  }

  const done = task.status === 'done';
  const rule = recurringFor(view, task);
  const move = (target: Parameters<typeof moveTask>[3]) => {
    const to = moveTask(dispatch, week, task.id, target);
    navigate({ name: 'week', week: to, taskId: task.id }, { replace: true });
  };
  // The task's day as it is shown, to offer a line above it. A line goes between two tasks that are both
  // still to do, so the first task of a day and a finished task cannot have one.
  const stored = view.week(week);
  const rows = dayRows(bucket(stored, task.day), stored.dividers);
  const place = rows.findIndex((row) => row.kind === 'task' && row.task.id === task.id);
  const over = task.status === 'done' ? undefined : rows[place - 1];
  const above = over?.kind === 'task' && over.task.status === 'done' ? undefined : over;
  const divide = () => dispatch({ type: 'divider.add', week, id: newId(), before: task.id });
  /** Changes the repeat, and follows the task if its new rule carries it into another week. */
  const repeat = (next: RepeatRule | null, restart = false) => {
    const to = setRepeat(dispatch, view, week, task, next, today, restart);
    if (to !== week) navigate({ name: 'week', week: to, taskId: task.id }, { replace: true });
  };

  return (
    <>
      <a className="scrim" href={close} aria-label="Close task" tabIndex={-1} />
      <aside className="panel" aria-label={`Task: ${task.title}`}>
        <div className="panel-top">
          <a className="btn btn-sm panel-back" href={close}>
            <span aria-hidden="true">‹</span> Back to week
          </a>
          {task.day ? (
            <span className={`pill day-${weekdayOf(task.day)}`}>{formatLong(task.day)}</span>
          ) : (
            <Chip>Unsorted</Chip>
          )}
        </div>

        <Title task={task} onSave={(title) => dispatch({ type: 'task.edit', week, id: task.id, title })} />

        <div className="chips">
          <ProjectSelect
            value={task.projectId}
            projects={view.projects}
            prefix="Claude Project: "
            onChange={(projectId) => dispatch({ type: 'task.edit', week, id: task.id, projectId })}
          />
          {task.assignee || done ? (
            <AgentSelect
              value={task.assignee ?? null}
              agents={view.agents}
              onChange={(assignee) => assign(dispatch, week, task.id, assignee)}
            />
          ) : (
            <HandOffButton task={task} week={week} agents={view.agents} today={today} />
          )}
          {task.moves >= 2 && <Chip>Moved {task.moves} times</Chip>}
          {task.createdAt && <Chip>Created {formatStamp(task.createdAt)}</Chip>}
        </div>

        {capture && (
          <section className="quote">
            <p className="muted small">From your voice note in Claude, {formatStamp(capture.at)}</p>
            <p>“{capture.text}”</p>
            <a className="small" href={href({ name: 'captures' })}>
              Open in Captures
            </a>
          </section>
        )}

        <Comments task={task} week={week} />

        <section className="card">
          <h2>Move</h2>
          <div className="options">
            {task.day !== today && <Option onClick={() => move({ day: today })}>Today</Option>}
            {task.day !== addDays(today, 1) && (
              <Option onClick={() => move({ day: addDays(today, 1) })}>Tomorrow</Option>
            )}
            <Option onClick={() => move({ unsortedIn: shiftWeek(week, 1) })}>Next week</Option>
            {task.day !== null && <Option onClick={() => move({ unsortedIn: week })}>Unsorted</Option>}
            <label className="opt opt-date">
              Pick a date
              <input
                type="date"
                value={task.day ?? ''}
                onChange={(event) => event.target.value && move({ day: event.target.value })}
              />
            </label>
          </div>
          <hr />
          <h2>Repeat</h2>
          {rule && !done && task.day && task.occurrence && task.day !== task.occurrence && (
            <div className="repeat-moved">
              <p>
                This one was moved to {formatLong(task.day)}. The repeat is unchanged:{' '}
                {describeRule(rule.rule, rule.start).replace(/^E/, 'e')}.
              </p>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  repeat(
                    movedRule(rule.rule, rule.start, task.occurrence ?? rule.start, task.day ?? today),
                    true,
                  )
                }
              >
                Repeat from this day instead
              </button>
            </div>
          )}
          <RepeatEditor
            rule={rule?.rule ?? null}
            start={rule?.start ?? task.day ?? today}
            after={task.occurrence ?? task.day ?? today}
            onChange={(next) => repeat(next)}
          />
          {above && (
            <>
              <hr />
              <h2>Divider</h2>
              <div className="options">
                {above.kind === 'divider' ? (
                  <Option onClick={() => dispatch({ type: 'divider.remove', week, id: above.divider.id })}>
                    Remove the divider above this task
                  </Option>
                ) : (
                  <Option onClick={divide}>Add a divider above this task</Option>
                )}
              </div>
            </>
          )}
        </section>

        <div className="actions panel-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setDone(dispatch, week, task, !done)}
          >
            {done ? 'Reopen' : 'Mark done'}
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              dropTask(dispatch, week, task);
              navigate({ name: 'week', week });
            }}
          >
            Drop it
          </button>
        </div>
      </aside>
    </>
  );
}

function Option({ onClick, on, children }: { onClick: () => void; on?: boolean; children: string }) {
  return (
    <button type="button" className={`opt ${on ? 'opt-on' : ''}`} aria-pressed={on} onClick={onClick}>
      {children}
    </button>
  );
}

function Title({ task, onSave }: { task: Task; onSave: (title: string) => void }) {
  const [draft, setDraft] = useState(task.title);
  useEffect(() => setDraft(task.title), [task.title]);
  const save = () => {
    const clean = draft.trim();
    if (clean && clean !== task.title) onSave(clean);
    else setDraft(task.title);
  };
  return (
    <textarea
      className="title-input"
      aria-label="Task title"
      rows={1}
      value={draft}
      onChange={(event) => setDraft(event.target.value.replace(/\n/g, ' '))}
      onBlur={save}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          event.currentTarget.blur();
        }
      }}
    />
  );
}

function Comments({ task, week }: { task: Task; week: WeekId }) {
  const dispatch = useDispatch();
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [deleting, setDeleting] = useState<string | null>(null);

  const save = (event: FormEvent) => {
    event.preventDefault();
    const text = tidy(draft);
    const was = task.comments.find((c) => c.id === editing)?.text;
    // Opening a comment only to look at it, with its dashes shown as dots, is not an edit.
    if (editing && text && was !== undefined && text !== tidy(withDots(was))) {
      dispatch({
        type: 'task.commentEdit',
        week,
        id: task.id,
        commentId: editing,
        text,
        at: new Date().toISOString(),
      });
    }
    setEditing(null);
  };

  return (
    <section className="comments">
      <h2>Comments</h2>
      <CommentForm onAdd={(text) => comment(dispatch, week, task.id, text)} />
      {task.comments.length === 0 && (
        <p className="muted small">
          Nothing yet. You can also tell Claude: “Circadian, comment on {task.title}: …”.
        </p>
      )}
      {[...task.comments].reverse().map((c) => (
        <article key={c.id}>
          <p className="muted small">
            {c.author === 'you' ? 'You' : c.author.charAt(0).toUpperCase() + c.author.slice(1)},{' '}
            {formatStamp(c.at)}
            {c.editedAt ? ', edited' : ''}
          </p>
          {editing === c.id ? (
            <form className="comment-form" onSubmit={save}>
              <ListArea
                aria-label="Edit comment"
                rows={Math.min(12, Math.max(3, draft.split('\n').length))}
                value={draft}
                onChange={setDraft}
                autoFocus
                {...NO_AUTOFILL}
              />
              <div className="actions">
                <button type="submit" className="btn btn-sm btn-primary" disabled={!tidy(draft)}>
                  Save
                </button>
                <button type="button" className="btn btn-sm" onClick={() => setEditing(null)}>
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <>
              <CommentBody text={c.text} />
              {deleting === c.id ? (
                <p className="comment-actions small">
                  Delete this comment?
                  <button
                    type="button"
                    className="link"
                    onClick={() =>
                      dispatch({ type: 'task.commentDelete', week, id: task.id, commentId: c.id })
                    }
                  >
                    Yes, delete
                  </button>
                  <button type="button" className="link" onClick={() => setDeleting(null)}>
                    Keep it
                  </button>
                </p>
              ) : (
                <p className="comment-actions small">
                  <button
                    type="button"
                    className="link"
                    onClick={() => {
                      setDraft(withDots(c.text));
                      setEditing(c.id);
                      setDeleting(null);
                    }}
                  >
                    Edit
                  </button>
                  <button type="button" className="link" onClick={() => setDeleting(c.id)}>
                    Delete
                  </button>
                </p>
              )}
            </>
          )}
        </article>
      ))}
    </section>
  );
}

/** A comment as shown: its text, with any lists in it drawn as dotted lists. */
function CommentBody({ text }: { text: string }) {
  return (
    <div className="comment-body">
      {blocks(text).map((block, index) =>
        block.kind === 'text' ? (
          <p key={index} className="comment-text">
            {block.text}
          </p>
        ) : (
          <Dots key={index} items={block.items} />
        ),
      )}
    </div>
  );
}

function Dots({ items }: { items: Item[] }) {
  return (
    <ul className="dotted">
      {items.map((item, index) => (
        <li key={index}>
          {item.text}
          {item.items.length > 0 && <Dots items={item.items} />}
        </li>
      ))}
    </ul>
  );
}

function CommentForm({ onAdd }: { onAdd: (text: string) => void }) {
  const [text, setText] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (tidy(text)) onAdd(tidy(text));
    setText('');
  };
  return (
    <form className="comment-form" onSubmit={submit}>
      <label htmlFor="new-comment" className="sr-only">
        Add a comment
      </label>
      <ListArea
        id="new-comment"
        rows={Math.min(12, Math.max(2, text.split('\n').length))}
        value={text}
        onChange={setText}
        placeholder="Add a comment. Type, or dictate with the keyboard mic."
        {...NO_AUTOFILL}
      />
      {tidy(text) && (
        <button type="submit" className="btn btn-sm btn-primary">
          Add comment
        </button>
      )}
    </form>
  );
}

const UNITS = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
  { value: 'year', label: 'Year' },
] as const;

type Preset = 'never' | 'day' | 'week' | 'month' | 'custom';

function presetOf(rule: RepeatRule | null): Preset {
  if (!rule) return 'never';
  const simple = rule.every === 1 && rule.ends.type === 'never' && rule.weekdays.length <= 1;
  return simple && rule.unit !== 'year' ? rule.unit : 'custom';
}

function RepeatEditor({
  rule,
  start,
  after,
  onChange,
}: {
  rule: RepeatRule | null;
  start: ISODate;
  after: ISODate;
  onChange: (rule: RepeatRule | null) => void;
}) {
  const [custom, setCustom] = useState(false);
  const preset = custom && rule ? 'custom' : presetOf(rule);
  const current = rule ?? DEFAULT_RULE;
  const weekdays = current.weekdays.length ? current.weekdays : [weekdayOf(start)];
  const next = rule ? nextOccurrence(rule, start, after) : null;
  const update = (patch: Partial<RepeatRule>) => onChange({ ...current, ...patch });

  const choose = (value: Preset) => {
    setCustom(value === 'custom');
    if (value === 'never') onChange(null);
    else if (value === 'custom') onChange(rule ?? DEFAULT_RULE);
    else onChange({ every: 1, unit: value, weekdays: [], ends: { type: 'never' } });
  };

  const toggleWeekday = (day: number) => {
    const set = new Set(weekdays);
    if (!set.delete(day)) set.add(day);
    if (set.size) update({ weekdays: [...set].sort((a, b) => a - b) });
  };

  return (
    <div className="repeat">
      <div className="options">
        {(['never', 'day', 'week', 'month', 'custom'] as const).map((value) => (
          <Option key={value} on={preset === value} onClick={() => choose(value)}>
            {{ never: 'Never', day: 'Daily', week: 'Weekly', month: 'Monthly', custom: 'Custom' }[value]}
          </Option>
        ))}
      </div>

      {preset === 'custom' && (
        <div className="repeat-custom">
          <div className="repeat-line">
            <span>Every</span>
            <div className="stepper">
              <button
                type="button"
                aria-label="Less often"
                disabled={current.every <= 1}
                onClick={() => update({ every: current.every - 1 })}
              >
                −
              </button>
              <output aria-label="Interval">{current.every}</output>
              <button
                type="button"
                aria-label="More often"
                onClick={() => update({ every: current.every + 1 })}
              >
                +
              </button>
            </div>
            <Segmented
              label="Unit"
              value={current.unit}
              options={UNITS}
              onChange={(unit) => update({ unit, weekdays: [] })}
            />
          </div>
          {current.unit === 'week' && (
            <div className="weekdays" role="group" aria-label="On these days">
              {WEEKDAY_NAMES.map((name, day) => (
                <button
                  key={name}
                  type="button"
                  className={`weekday day-${day}`}
                  aria-pressed={weekdays.includes(day)}
                  aria-label={name}
                  onClick={() => toggleWeekday(day)}
                >
                  {name.slice(0, 1)}
                </button>
              ))}
            </div>
          )}
          <div className="repeat-line">
            <span>Ends</span>
            <Option on={current.ends.type === 'never'} onClick={() => update({ ends: { type: 'never' } })}>
              Never
            </Option>
            <Option
              on={current.ends.type === 'on'}
              onClick={() => update({ ends: { type: 'on', date: addDays(start, 90) } })}
            >
              On a date
            </Option>
            <Option
              on={current.ends.type === 'after'}
              onClick={() => update({ ends: { type: 'after', count: 10 } })}
            >
              After a count
            </Option>
          </div>
          {current.ends.type === 'on' && (
            <label className="repeat-line">
              <span>Last day</span>
              <input
                type="date"
                value={current.ends.date}
                min={start}
                onChange={(event) =>
                  event.target.value && update({ ends: { type: 'on', date: event.target.value } })
                }
              />
            </label>
          )}
          {current.ends.type === 'after' && (
            <label className="repeat-line">
              <span>Times</span>
              <input
                type="number"
                min={1}
                max={999}
                value={current.ends.count}
                onChange={(event) =>
                  update({ ends: { type: 'after', count: Math.max(1, Number(event.target.value) || 1) } })
                }
              />
            </label>
          )}
        </div>
      )}

      {rule ? (
        <p className={`summary day-${weekdayOf(next ?? start)}`}>
          <Arc size={22} day={weekdayOf(next ?? start)} weight={18} />
          <span>
            {describeRule(rule, start)}. {next ? `Next one: ${formatLong(next)}.` : 'No more after this one.'}
          </span>
        </p>
      ) : (
        <p className="muted small">
          Custom takes any interval, such as every 3 days or every 2 weeks on Friday.
        </p>
      )}
    </div>
  );
}
