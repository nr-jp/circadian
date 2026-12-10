/** Shows where a voice note ended up: each thing filed from it, with a link to it. */
import { href } from '../app/router';
import { formatShort, weekNumber } from '../domain/dates';
import { projectName, type Outcome } from '../domain/selectors';
import type { Workspace } from '../domain/workspace';
import { Chip } from './kit';

export const TYPE_LABEL = {
  task: 'Task',
  note: 'Note',
  decision: 'Decision',
  reference: 'Reference',
} as const;

export function ExternalLink({
  url,
  children,
  className,
}: {
  url: string;
  children: string;
  className?: string;
}) {
  return (
    <a className={className} href={url} target="_blank" rel="noreferrer noopener">
      {children}
    </a>
  );
}

function Row({ outcome, view }: { outcome: Outcome; view: Workspace }) {
  switch (outcome.kind) {
    case 'pending':
      return (
        <>
          <Chip>Waiting in Inbox</Chip>
          <a className="row-title" href={href({ name: 'inbox' })}>
            {outcome.item.text}
          </a>
        </>
      );
    case 'task': {
      const { task, week } = outcome;
      const project = projectName(view, task.projectId);
      return (
        <>
          <Chip>
            {task.status === 'done' ? 'Task, done' : task.status === 'dropped' ? 'Task, dropped' : 'Task'}
          </Chip>
          <a className="row-title" href={href({ name: 'week', week, taskId: task.id })}>
            {task.title}
          </a>
          {project && <Chip>{project}</Chip>}
          <span className="muted small">
            {task.day ? formatShort(task.day) : `Unsorted, week ${weekNumber(week)}`}
          </span>
        </>
      );
    }
    case 'entry': {
      const { entry } = outcome;
      const project = projectName(view, entry.projectId);
      return (
        <>
          <Chip>{TYPE_LABEL[entry.type]}</Chip>
          {entry.projectId ? (
            <a className="row-title" href={href({ name: 'project', id: entry.projectId })}>
              {entry.text}
            </a>
          ) : (
            <span className="row-title">{entry.text}</span>
          )}
          {project && <Chip>{project}</Chip>}
        </>
      );
    }
    case 'comment':
      return (
        <>
          <Chip>Comment</Chip>
          <a className="row-title" href={href({ name: 'week', week: outcome.week, taskId: outcome.task.id })}>
            On “{outcome.task.title}”: {outcome.comment.text}
          </a>
        </>
      );
    case 'link':
      return (
        <>
          <Chip>{outcome.link.kind === 'artifact' ? 'Artifact in Claude' : 'Conversation in Claude'}</Chip>
          <ExternalLink className="row-title" url={outcome.link.url}>
            {outcome.link.title || outcome.link.url}
          </ExternalLink>
        </>
      );
  }
}

const keyOf = (outcome: Outcome) =>
  outcome.kind === 'pending'
    ? outcome.item.id
    : outcome.kind === 'task'
      ? outcome.task.id
      : outcome.kind === 'entry'
        ? outcome.entry.id
        : outcome.kind === 'comment'
          ? outcome.comment.id
          : outcome.link.id;

export function OutcomeList({ outcomes, view }: { outcomes: Outcome[]; view: Workspace }) {
  return (
    <ul className="rows outcomes">
      {outcomes.map((outcome) => (
        <li key={`${outcome.kind}:${keyOf(outcome)}`} className="row">
          <Row outcome={outcome} view={view} />
        </li>
      ))}
    </ul>
  );
}
