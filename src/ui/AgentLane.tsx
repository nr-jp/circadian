/**
 * The agent lane beside each day on wide screens.
 *
 * At rest it is a slim rail with one quiet drop spot. Hold a task over it and it opens to the left; let go and
 * it asks who gets the task and what they should know. Clicking the rail opens the same lane to show what is
 * already with an agent.
 */
import { useDroppable } from '@dnd-kit/core';
import { useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { href } from '../app/router';
import type { ISODate, Weekday, WeekId } from '../domain/dates';
import type { Agent, Task } from '../domain/schema';
import { handOffState, lastReport, type HandOffState } from '../domain/selectors';
import { Arc } from './Arc';

/** The lane needs room beside the task list, so it only appears on wide windows. */
export const LANE_QUERY = '(min-width: 1500px)';

const PREFIX = 'agent:';
export const laneId = (day: ISODate | null): string => `${PREFIX}${day ?? 'unsorted'}`;
export const isLaneId = (id: string): boolean => id.startsWith(PREFIX);
export function laneDay(id: string): ISODate | null {
  const key = id.slice(PREFIX.length);
  return key === 'unsorted' ? null : key;
}

const STATE_LABEL: Record<HandOffState, string> = {
  new: 'Not started',
  working: 'Working',
  needsYou: 'Needs you',
  done: 'Done',
};

export interface LaneProps {
  /** The day this lane belongs to, or null for Unsorted. */
  day: ISODate | null;
  /** Whose colour the lane wears. */
  weekday: Weekday;
  /** How the section is named out loud: "Friday", "Unsorted". */
  place: string;
  week: WeekId;
  agents: Agent[];
  /** Tasks in this section that are already with an agent. */
  handed: Task[];
  /** Opened by a click, to read what is with the agents. */
  open: boolean;
  /** A task that was just dropped here and is waiting for its agent and instructions. */
  pending: Task | null;
  /** The agent picked last time, offered first. */
  lastAgent: string | null;
  nameOf: (agentId: string) => string;
  onOpen: (open: boolean) => void;
  onHandOff: (agentId: string, instructions: string) => void;
  onCancel: () => void;
  onTakeBack: (task: Task) => void;
}

export function AgentLane(props: LaneProps) {
  const { day, weekday, place, handed, open, pending, onOpen } = props;
  const { setNodeRef, isOver } = useDroppable({ id: laneId(day) });
  const expanded = isOver || open || pending !== null;
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && open && !pending) onOpen(false);
  };
  return (
    <aside
      className={`lane day-${weekday} ${expanded ? 'lane-open' : ''}`}
      aria-label={`Agents, ${place}`}
      onKeyDown={onKeyDown}
    >
      <div ref={setNodeRef} className="lane-panel">
        {pending ? (
          <HandOffForm key={pending.id} {...props} task={pending} />
        ) : isOver ? (
          <div className="lane-drop">
            <Arc size={30} day={weekday} weight={18} />
            <strong>Release to hand it off</strong>
            <span>You pick the agent next</span>
          </div>
        ) : open ? (
          <LaneList {...props} />
        ) : (
          <button
            type="button"
            className="lane-spot"
            aria-expanded={false}
            aria-label={`Hand to agent, ${place}. ${handed.length} with agents. Open to see them.`}
            onClick={() => onOpen(true)}
          >
            Hand to agent
          </button>
        )}
      </div>
    </aside>
  );
}

function HandOffForm({ task, agents, lastAgent, onHandOff, onCancel }: LaneProps & { task: Task }) {
  const listed = (id: string | null | undefined) => (agents.some((agent) => agent.id === id) ? id : null);
  const [agent, setAgent] = useState(listed(task.assignee) ?? listed(lastAgent) ?? agents[0]?.id ?? null);
  const [text, setText] = useState('');
  const send = () => {
    if (agent) onHandOff(agent, text);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onCancel();
    } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      send();
    }
  };
  return (
    <form
      className="handoff"
      aria-label={`Hand off ${task.title}`}
      onKeyDown={onKeyDown}
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      <p className="handoff-title">{task.title}</p>
      <fieldset className="handoff-agents">
        <legend>Hand it to</legend>
        {agents.map((option) => (
          <label key={option.id} className={`chip chip-pick ${agent === option.id ? 'chip-agent' : ''}`}>
            <input
              type="radio"
              className="sr-only"
              name="handoff-agent"
              checked={agent === option.id}
              onChange={() => setAgent(option.id)}
            />
            {option.name}
          </label>
        ))}
        <a className="chip chip-add" href={href({ name: 'settings' })}>
          + Add agent
        </a>
      </fieldset>
      <label className="handoff-note">
        <span>Instructions, optional</span>
        <textarea
          rows={3}
          value={text}
          autoFocus
          placeholder="Anything they should know"
          onChange={(event) => setText(event.target.value)}
        />
      </label>
      <div className="handoff-actions">
        <button type="submit" className="btn btn-sm btn-primary" disabled={!agent}>
          Hand off
        </button>
        <button type="button" className="btn btn-sm" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function LaneList({ place, week, weekday, handed, nameOf, onOpen, onTakeBack }: LaneProps) {
  return (
    <div className="lane-list">
      <div className="lane-list-head">
        <strong>With agents</strong>
        <button type="button" className="btn btn-sm" autoFocus onClick={() => onOpen(false)}>
          Close
        </button>
      </div>
      {handed.length === 0 && (
        <p className="lane-empty">Nothing in {place} is with an agent. Drag a task here to hand it off.</p>
      )}
      {handed.map((task) => {
        const state = handOffState(task);
        const report = lastReport(task);
        return (
          <article key={task.id} className="lane-card">
            <a
              className={`lane-card-title ${state === 'done' ? 'row-done' : ''}`}
              href={href({ name: 'week', week, taskId: task.id })}
            >
              {task.title}
            </a>
            {report && <p className="lane-card-line">{report.text}</p>}
            <div className="lane-card-foot">
              <Arc size={15} day={weekday} weight={20} />
              <b>{nameOf(task.assignee ?? '')}</b>
              <span className={state === 'needsYou' ? 'pill-needs' : 'lane-card-state'}>
                {STATE_LABEL[state]}
              </span>
            </div>
            <button type="button" className="link lane-card-back" onClick={() => onTakeBack(task)}>
              Take back
            </button>
          </article>
        );
      })}
    </div>
  );
}

/** The section's count when some of its work is with agents: what is yours, what is theirs, who is waiting. */
export function LaneCount({
  mine,
  handed,
  fallback,
  nameOf,
  onOpen,
}: {
  mine: Task[];
  handed: Task[];
  /** What to say when nothing open is with an agent. */
  fallback: string;
  nameOf: (agentId: string) => string;
  onOpen: () => void;
}): ReactNode {
  const open = handed.filter((task) => task.status === 'open');
  if (!open.length) return fallback;
  const names = (tasks: Task[]) => [...new Set(tasks.map((task) => nameOf(task.assignee ?? '')))];
  const who = names(open);
  const waiting = open.filter((task) => handOffState(task) === 'needsYou');
  const waitingWho = names(waiting);
  const yours = mine.filter((task) => task.status === 'open').length;
  // The header itself may be a button that folds the day, so these clicks stop there.
  const show = (event: MouseEvent) => {
    event.stopPropagation();
    onOpen();
  };
  return (
    <>
      {yours > 0 && `${yours} yours, `}
      <button type="button" className="link" onClick={show}>
        {open.length} with {who.length === 1 ? who[0] : 'agents'}
      </button>
      {waiting.length > 0 && (
        <button type="button" className="pill-needs" onClick={show}>
          {waitingWho.length === 1 ? `${waitingWho[0]} needs you` : `${waiting.length} need you`}
        </button>
      )}
    </>
  );
}
