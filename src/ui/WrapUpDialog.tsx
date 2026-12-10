/** End-of-week wrap-up: move what is left to the next week, in one go. */
import { useState } from 'react';
import { useData, useDispatch } from '../app/context';
import { navigate } from '../app/router';
import type { WrapUpMode } from '../domain/commands';
import {
  formatShort,
  formatWeekRange,
  weekdayName,
  weekdayOf,
  weekNumber,
  type WeekId,
} from '../domain/dates';
import { projectName, wrapUpPlan } from '../domain/selectors';
import { paths } from '../domain/workspace';
import { Arc } from './Arc';
import { Chip, Dialog } from './kit';

export function WrapUpDialog({ from, to, onClose }: { from: WeekId; to: WeekId; onClose: () => void }) {
  const dispatch = useDispatch();
  const { view } = useData([paths.week(from), paths.week(to), paths.recurring, paths.projects]);
  const plan = wrapUpPlan(view, from);
  const [mode, setMode] = useState<WrapUpMode>('unsorted');
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const chosen = plan.moving.filter((task) => !skipped.has(task.id));

  const toggle = (id: string) => {
    const next = new Set(skipped);
    if (!next.delete(id)) next.add(id);
    setSkipped(next);
  };

  const confirm = () => {
    dispatch({ type: 'week.wrapUp', from, to, ids: chosen.map((task) => task.id), mode });
    onClose();
    navigate({ name: 'week', week: to });
  };

  return (
    <Dialog title={`Wrap up week ${weekNumber(from)}`} onClose={onClose} className="wrap">
      <h1>Wrap up week {weekNumber(from)}</h1>
      <p className="muted">
        Move what is left to week {weekNumber(to)}, {formatWeekRange(to)}.
      </p>

      <div className="choices" role="radiogroup" aria-label="Where should they land?">
        <label className={`choice ${mode === 'unsorted' ? 'choice-on' : ''}`}>
          <input
            type="radio"
            name="wrap-mode"
            checked={mode === 'unsorted'}
            onChange={() => setMode('unsorted')}
          />
          <span>
            <strong>Unsorted</strong>
            <span className="muted">
              Everything lands at the top of week {weekNumber(to)}. You give it a day when you plan the week.
            </span>
          </span>
        </label>
        <label className={`choice ${mode === 'sameDays' ? 'choice-on' : ''}`}>
          <input
            type="radio"
            name="wrap-mode"
            checked={mode === 'sameDays'}
            onChange={() => setMode('sameDays')}
          />
          <span>
            <strong>Same days</strong>
            <span className="muted">Each task keeps its weekday.</span>
          </span>
        </label>
      </div>

      {plan.moving.length > 0 && (
        <>
          <h2>
            Moving, {chosen.length} {chosen.length === 1 ? 'task' : 'tasks'}
          </h2>
          <ul className="rows">
            {plan.moving.map((task) => {
              const project = projectName(view, task.projectId);
              return (
                <li key={task.id} className="row">
                  <label className="row-check">
                    <input
                      type="checkbox"
                      className="check"
                      checked={!skipped.has(task.id)}
                      onChange={() => toggle(task.id)}
                    />
                    <span className="row-title">{task.title}</span>
                  </label>
                  {project && <Chip>{project}</Chip>}
                  <span className="from-day">
                    {task.day ? (
                      <>
                        <i className={`dot day-${weekdayOf(task.day)}`} />
                        {weekdayName(task.day)}
                      </>
                    ) : (
                      'Unsorted'
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {plan.recurring.length > 0 && (
        <>
          <h2>Recurring, back on their own days</h2>
          <p className="muted small">These do not pile up. The next one simply takes its place.</p>
          <ul className="rows">
            {plan.recurring.map(({ task, label, next }) => (
              <li key={task.id} className="row">
                <Arc size={20} day={next ? weekdayOf(next) : 0} weight={18} />
                <span className="row-title">{task.title}</span>
                <span className="muted small">{label}</span>
                {next && <Chip className={`chip-day day-${weekdayOf(next)}`}>{formatShort(next)}</Chip>}
              </li>
            ))}
          </ul>
        </>
      )}

      <div className="actions">
        <button type="button" className="btn btn-primary" onClick={confirm}>
          {chosen.length
            ? `Move ${chosen.length} ${chosen.length === 1 ? 'task' : 'tasks'} to week ${weekNumber(to)}`
            : `Close week ${weekNumber(from)}`}
        </button>
        <button type="button" className="btn" onClick={onClose}>
          Not now
        </button>
      </div>
    </Dialog>
  );
}
