/**
 * "Hand to agent": the button on a task and the small form behind it. The person picks one of the agents
 * they have connected, says anything the agent should know, and the task changes hands in one step.
 */
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { handOff } from '../app/actions';
import { useDispatch } from '../app/context';
import { href } from '../app/router';
import { weekdayOf, type ISODate, type WeekId } from '../domain/dates';
import { tidy } from '../domain/lists';
import type { Agent, Task } from '../domain/schema';
import { Dialog } from './kit';
import { ListArea } from './ListArea';

/** The agent picked last time, offered first the next time. Only for this visit. */
let lastAgent: string | null = null;

export function HandOffButton({
  task,
  week,
  agents,
  today,
  className = '',
}: {
  task: Task;
  week: WeekId;
  agents: Agent[];
  /** The button wears the task's day running into the next, or today's when the task has no day. */
  today: ISODate;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className={`btn btn-sm btn-agent day-${weekdayOf(task.day ?? today)} ${className}`}
        aria-label={`Hand to agent: ${task.title}`}
        onClick={() => setOpen(true)}
      >
        Hand to agent
      </button>
      {open && <HandOffDialog task={task} week={week} agents={agents} onClose={() => setOpen(false)} />}
    </>
  );
}

function HandOffDialog({
  task,
  week,
  agents,
  onClose,
}: {
  task: Task;
  week: WeekId;
  agents: Agent[];
  onClose: () => void;
}) {
  const dispatch = useDispatch();
  const listed = (id: string | null | undefined) => (agents.some((agent) => agent.id === id) ? id : null);
  const [agent, setAgent] = useState(listed(task.assignee) ?? listed(lastAgent) ?? agents[0]?.id ?? null);
  const [text, setText] = useState('');
  const note = useRef<HTMLTextAreaElement>(null);

  // A dialog puts the cursor on its close button when it opens. Typing should land in the instructions.
  useEffect(() => note.current?.focus(), []);

  const send = () => {
    if (!agent) return;
    handOff(dispatch, week, task.id, agent, task.day, tidy(text));
    lastAgent = agent;
    onClose();
  };
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    send();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      send();
    }
  };

  return (
    <Dialog title="Hand to agent" onClose={onClose} className="dialog-handoff">
      <form className="handoff" onSubmit={onSubmit} onKeyDown={onKeyDown}>
        <h2>Hand to agent</h2>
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
          <ListArea
            ref={note}
            rows={Math.min(12, Math.max(4, text.split('\n').length))}
            value={text}
            placeholder="Anything they should know"
            onChange={setText}
          />
        </label>
        <p className="form-hint">
          Your instructions are saved as a comment on the task, so the agent reads them before it starts.
        </p>
        <div className="actions">
          <button type="submit" className="btn btn-primary" disabled={!agent}>
            Hand off
          </button>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Dialog>
  );
}
