/**
 * The week board: Unsorted on top, then a section per day. Tasks drag between them, and on wide screens onto
 * the agent lane beside each day.
 */
import {
  closestCenter,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  pointerWithin,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react';
import { addTask, assign, handOff, moveTask, setDone, type Dispatch } from '../app/actions';
import { useApp, useData, useDispatch } from '../app/context';
import { useMediaQuery } from '../app/media';
import { href } from '../app/router';
import { missingOccurrences } from '../domain/commands';
import {
  formatDayMonth,
  formatStamp,
  formatTime,
  formatWeekRange,
  shiftWeek,
  WEEKDAY_NAMES,
  weekdayOf,
  weekIdOf,
  weekNumber,
  type ISODate,
  type Weekday,
  type WeekId,
} from '../domain/dates';
import { shortLabel } from '../domain/recurrence';
import type { CalendarEvent, Task } from '../domain/schema';
import { agentName, agentsInUse, byOwner, weekView, wrapUpPlan, type DayView } from '../domain/selectors';
import { paths, type Workspace } from '../domain/workspace';
import { AgentLane, isLaneId, laneDay, laneId, LANE_QUERY, LaneCount } from './AgentLane';
import { Arc } from './Arc';
import {
  AgentSelect,
  Chip,
  NO_AUTOFILL,
  PageError,
  PageHeader,
  PageLoading,
  ProjectSelect,
  useTodayIndex,
} from './kit';
import { TaskPanel } from './TaskPanel';
import { WrapUpDialog } from './WrapUpDialog';

/** Brings an "add task" field into view and puts the cursor in it. */
function focusAddField(input: HTMLInputElement | null): void {
  if (!input) return;
  input.scrollIntoView({ block: 'center', behavior: 'smooth' });
  input.focus({ preventScroll: true });
}

const UNSORTED = 'bucket:unsorted';
const bucketId = (day: ISODate | null) => (day ? `bucket:${day}` : UNSORTED);

/**
 * Prefer the agent lane under the pointer (it lies over the rows when open), then the row, then the list, then
 * whatever is nearest (for keyboards).
 */
const collision: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  const lanes = hits.filter((hit) => isLaneId(String(hit.id)));
  if (lanes.length) return lanes;
  const rows = hits.filter((hit) => !String(hit.id).includes(':'));
  return rows.length ? rows : hits.length ? hits : closestCenter(args);
};

interface RowContext {
  week: WeekId;
  today: ISODate;
  view: Workspace;
  dispatch: Dispatch;
  /** A task dropped on an agent lane that is still waiting for its agent, shown faded in its old place. */
  pendingId: string | null;
}

export function WeekPage({ week, taskId }: { week: WeekId; taskId?: string }) {
  const { today } = useApp();
  const dispatch = useDispatch();
  const todayIndex = useTodayIndex();
  const current = weekIdOf(today);
  // The agent lane looks at this week and last to see whether agents are in use, whatever week is shown.
  const recent = [...new Set([week, current, shiftWeek(current, -1)])];
  const data = useData([
    ...recent.map(paths.week),
    paths.recurring,
    paths.projects,
    paths.events,
    paths.agents,
  ]);
  const wide = useMediaQuery(LANE_QUERY);
  const [laneOpen, setLaneOpen] = useState<string | null>(null);
  const [handoff, setHandoff] = useState<{ id: string; day: ISODate | null } | null>(null);
  const [lastAgent, setLastAgent] = useState<string | null>(null);
  const [wrapping, setWrapping] = useState(false);
  const [dragging, setDragging] = useState<string | null>(null);
  const [shown, setShown] = useState<Record<ISODate, boolean>>({});
  const addRef = useRef<HTMLInputElement>(null);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  // Recurring tasks appear in a week the first time it is opened, for this week and later ones only.
  const { ready, view: workspace } = data;
  useEffect(() => {
    if (ready && week >= current && missingOccurrences(workspace, week).length)
      dispatch({ type: 'week.materialize', week });
  }, [ready, week, current, workspace, dispatch]);

  useEffect(() => {
    const focusAdd = () => focusAddField(addRef.current);
    window.addEventListener('circadian:add', focusAdd);
    return () => window.removeEventListener('circadian:add', focusAdd);
  }, []);

  if (!ready)
    return data.error ? (
      <PageError message={data.error} onRetry={data.retry} />
    ) : (
      <PageLoading label="Loading your week" />
    );

  const view = weekView(workspace, week);
  const plan = wrapUpPlan(workspace, week);
  const left = plan.moving.length + plan.recurring.length;
  const isPast = week < current;
  const wrapTarget = isPast ? current : shiftWeek(week, 1);
  const showBanner = left > 0 && (isPast || (week === current && todayIndex >= 4));
  const allTasks = [...view.unsorted, ...view.days.flatMap((day) => day.tasks)];
  const lanes = wide && agentsInUse(workspace, recent);
  const pending = lanes ? handoff : null;
  const context: RowContext = { week, today, view: workspace, dispatch, pendingId: pending?.id ?? null };
  const nameOf = (agentId: string) => agentName(workspace, agentId);

  /** With lanes on, a section lists only the person's own tasks; the rest sit in its lane. */
  const laneParts = (
    day: ISODate | null,
    weekday: Weekday,
    place: string,
    tasks: Task[],
    fallback: string,
  ) => {
    if (!lanes) return { tasks, count: fallback as ReactNode, lane: undefined };
    const { mine, handed } = byOwner(tasks);
    const id = laneId(day);
    const dropped = pending && pending.day === day ? allTasks.find((t) => t.id === pending.id) : undefined;
    return {
      tasks: mine,
      count: (
        <LaneCount
          mine={mine}
          handed={handed}
          fallback={fallback}
          nameOf={nameOf}
          onOpen={() => setLaneOpen(id)}
        />
      ),
      lane: (
        <AgentLane
          day={day}
          weekday={weekday}
          place={place}
          week={week}
          agents={workspace.agents}
          handed={handed}
          open={laneOpen === id}
          pending={dropped ?? null}
          lastAgent={lastAgent}
          nameOf={nameOf}
          onOpen={(open) => setLaneOpen(open ? id : null)}
          onHandOff={(agentId, instructions) => {
            if (dropped) handOff(dispatch, week, dropped.id, agentId, day, instructions);
            setLastAgent(agentId);
            setHandoff(null);
            setLaneOpen(id);
          }}
          onCancel={() => setHandoff(null)}
          onTakeBack={(task) => assign(dispatch, week, task.id, null)}
        />
      ),
    };
  };
  const unsorted = laneParts(
    null,
    todayIndex,
    'Unsorted',
    view.unsorted,
    view.unsorted.length ? `${view.unsorted.length} open` : '',
  );
  const draggedTask = allTasks.find((task) => task.id === dragging);
  const synced = workspace.events.syncedAt;

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDragging(null);
    if (!over) return;
    const id = String(active.id);
    const target = String(over.id);
    const task = allTasks.find((t) => t.id === id);
    if (!task) return;
    if (isLaneId(target)) {
      // Nothing is saved yet: the lane asks who gets it and what they should know.
      setLaneOpen(null);
      setHandoff({ id, day: laneDay(target) });
      return;
    }
    if (target === 'week:next' || target === 'week:prev') {
      moveTask(dispatch, week, id, { unsortedIn: shiftWeek(week, target === 'week:next' ? 1 : -1) });
      return;
    }
    const listOf = (day: ISODate | null) =>
      day ? (view.days.find((d) => d.date === day)?.tasks ?? []) : view.unsorted;
    let day: ISODate | null;
    let before: string | null = null;
    if (target.startsWith('bucket:')) {
      day = target === UNSORTED ? null : target.slice(7);
      const list = listOf(day);
      if (task.day === day && list[list.length - 1]?.id === id) return;
    } else {
      const overTask = allTasks.find((t) => t.id === target);
      if (!overTask || overTask.id === id) return;
      day = overTask.day;
      const list = listOf(day);
      const from = list.findIndex((t) => t.id === id);
      const to = list.findIndex((t) => t.id === target);
      // Dragging down within a list lands after the row you drop on; otherwise before it.
      before = from >= 0 && from < to ? (list[to + 1]?.id ?? null) : target;
    }
    moveTask(dispatch, week, id, day ? { day } : { unsortedIn: week }, before);
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collision}
      onDragStart={(event) => {
        setHandoff(null);
        setDragging(String(event.active.id));
      }}
      onDragCancel={() => setDragging(null)}
      onDragEnd={onDragEnd}
    >
      <PageHeader
        title={`Week ${weekNumber(week)}`}
        sub={
          <>
            {formatWeekRange(week)}.{synced ? ` Calendars last changed ${formatStamp(synced)}.` : ''}
          </>
        }
      >
        <WeekLink id="week:prev" week={shiftWeek(week, -1)} label="Previous week" />
        {week !== current && (
          <a className="btn" href={href({ name: 'week', week: current })}>
            This week
          </a>
        )}
        <WeekLink id="week:next" week={shiftWeek(week, 1)} label="Next week" />
        {left > 0 && (
          <button type="button" className="btn" onClick={() => setWrapping(true)}>
            Wrap up week
          </button>
        )}
        <button
          type="button"
          className="btn btn-primary hide-narrow"
          onClick={() => focusAddField(addRef.current)}
        >
          Add task
        </button>
      </PageHeader>

      <WeekStrip days={view.days} today={today} />

      {showBanner && (
        <div className={`banner ${isPast ? '' : `day-${todayIndex} banner-day`}`}>
          {!isPast && <Arc size={30} day={todayIndex} progress={view.days[todayIndex]?.progress ?? 0} mono />}
          <p>
            <strong>
              {isPast ? `Week ${weekNumber(week)} is over.` : `${WEEKDAY_NAMES[todayIndex]} is nearly done.`}
            </strong>{' '}
            {left === 1 ? '1 task is' : `${left} tasks are`} still open
            {isPast ? '' : ` in week ${weekNumber(week)}`}.
          </p>
          <button type="button" className="btn btn-primary" onClick={() => setWrapping(true)}>
            Wrap up week
          </button>
        </div>
      )}

      {lanes && (
        <div className="lane-heads" aria-hidden="true">
          <span>Mine</span>
          <span className="lane-heads-agents">
            <Arc size={16} day={todayIndex} />
            Agents
          </span>
        </div>
      )}

      <Section
        id={UNSORTED}
        title="Unsorted"
        note="No day yet. Drag onto a day when you know."
        count={unsorted.count}
        tasks={unsorted.tasks}
        lane={unsorted.lane}
        context={context}
      >
        <AddTask
          label="Add a task with no day yet"
          placeholder="Add task to Unsorted"
          inputRef={week === current ? undefined : addRef}
          onAdd={(title) => addTask(dispatch, week, title, null)}
        />
      </Section>

      {view.days.map((day) => {
        const isToday = day.date === today;
        const collapsed =
          shown[day.date] === undefined
            ? day.date < today && day.open === 0 && day.done > 0
            : !shown[day.date];
        const parts = collapsed
          ? undefined
          : laneParts(
              day.date,
              day.weekday,
              WEEKDAY_NAMES[day.weekday],
              day.tasks,
              countLabel(day.open, day.done),
            );
        return (
          <DaySection
            key={day.date}
            day={day}
            parts={parts}
            isToday={isToday}
            collapsed={collapsed}
            onToggle={() => setShown({ ...shown, [day.date]: collapsed })}
            inputRef={isToday ? addRef : undefined}
            context={context}
          />
        );
      })}

      <DragOverlay>
        {draggedTask && <ul className="rows overlay">{<RowBody task={draggedTask} context={context} />}</ul>}
      </DragOverlay>

      {wrapping && <WrapUpDialog from={week} to={wrapTarget} onClose={() => setWrapping(false)} />}
      {taskId && <TaskPanel week={week} taskId={taskId} />}
    </DndContext>
  );
}

/** Previous and next week are also places to drop a task. */
function WeekLink({ id, week, label }: { id: string; week: WeekId; label: string }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <a ref={setNodeRef} className={`btn ${isOver ? 'btn-over' : ''}`} href={href({ name: 'week', week })}>
      {label}
    </a>
  );
}

function WeekStrip({ days, today }: { days: DayView[]; today: ISODate }) {
  return (
    <nav className="strip" aria-label="Days of the week">
      {days.map((day) => {
        const isToday = day.date === today;
        const dayNumber = Number(day.date.slice(8));
        return (
          <button
            key={day.date}
            type="button"
            className={`strip-day day-${day.weekday} ${isToday ? 'strip-today' : ''}`}
            aria-current={isToday ? 'date' : undefined}
            onClick={() =>
              document
                .getElementById(`day-${day.date}`)
                ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
            }
          >
            <Arc size={18} day={day.weekday} progress={day.progress} mono={isToday} />
            <span className="strip-short">
              <span>{WEEKDAY_NAMES[day.weekday].slice(0, 1)}</span>
              <b>{dayNumber}</b>
            </span>
            <span className="strip-long">
              {isToday
                ? `${WEEKDAY_NAMES[day.weekday]} ${dayNumber}, today`
                : `${WEEKDAY_NAMES[day.weekday].slice(0, 3)} ${dayNumber}`}
            </span>
          </button>
        );
      })}
    </nav>
  );
}

function countLabel(open: number, done: number): string {
  if (open && done) return `${open} open, ${done} done`;
  if (open) return `${open} open`;
  return done ? `${done} done, nothing open` : '';
}

function DaySection({
  day,
  isToday,
  collapsed,
  onToggle,
  inputRef,
  context,
  parts,
}: {
  day: DayView;
  /** The day's own tasks, count and agent lane when lanes are on and the day is unfolded. */
  parts?: { tasks: Task[]; count: ReactNode; lane: ReactNode };
  isToday: boolean;
  collapsed: boolean;
  onToggle: () => void;
  inputRef?: RefObject<HTMLInputElement | null>;
  context: RowContext;
}) {
  const past = day.date < context.today;
  const canToggle = past && day.tasks.length > 0;
  return (
    <Section
      id={bucketId(day.date)}
      anchor={`day-${day.date}`}
      className={`day-${day.weekday} ${isToday ? 'day-today' : 'day-tinted'}`}
      arc={<Arc size={isToday ? 30 : 22} day={day.weekday} progress={day.progress} mono={isToday} />}
      title={WEEKDAY_NAMES[day.weekday]}
      note={formatDayMonth(day.date)}
      badge={isToday ? 'Today' : undefined}
      count={parts?.count ?? countLabel(day.open, day.done)}
      tasks={collapsed ? [] : (parts?.tasks ?? day.tasks)}
      lane={parts?.lane}
      events={collapsed ? [] : day.events}
      context={context}
      onHeaderClick={canToggle ? onToggle : undefined}
      action={
        // The whole header toggles the day; the button is there so the keyboard and screen readers can too.
        canToggle ? (
          <button type="button" className="btn btn-sm" aria-expanded={!collapsed}>
            {collapsed ? 'Show' : 'Hide'}
          </button>
        ) : undefined
      }
    >
      {!collapsed && (
        <AddTask
          label={`Add a task to ${WEEKDAY_NAMES[day.weekday]}`}
          placeholder={`Add task to ${WEEKDAY_NAMES[day.weekday]}`}
          inputRef={inputRef}
          onAdd={(title) => addTask(context.dispatch, context.week, title, day.date)}
        />
      )}
    </Section>
  );
}

interface SectionProps {
  id: string;
  anchor?: string;
  className?: string;
  arc?: ReactNode;
  title: string;
  note?: string;
  badge?: string;
  count: ReactNode;
  tasks: Task[];
  /** The agent lane beside the tasks, on wide screens. */
  lane?: ReactNode;
  events?: CalendarEvent[];
  context: RowContext;
  action?: ReactNode;
  onHeaderClick?: () => void;
  children?: ReactNode;
}

function Section({
  id,
  anchor,
  className = '',
  arc,
  title,
  note,
  badge,
  count,
  tasks,
  lane,
  events = [],
  context,
  action,
  onHeaderClick,
  children,
}: SectionProps) {
  const { setNodeRef, isOver } = useDroppable({ id });
  const body = (
    <>
      {events.length > 0 && (
        <ul className="rows events">
          {events.map((event) => (
            <li key={event.id} className="row event">
              <span className="event-time">{event.allDay ? 'All day' : formatTime(event.start)}</span>
              <span className="row-title">{event.title}</span>
              {event.calendar && <Chip>{event.calendar}</Chip>}
            </li>
          ))}
        </ul>
      )}
      <SortableContext items={tasks.map((task) => task.id)} strategy={verticalListSortingStrategy}>
        <ul className="rows">
          {tasks.map((task) => (
            <TaskRow key={task.id} task={task} context={context} />
          ))}
        </ul>
      </SortableContext>
      {children}
    </>
  );
  return (
    <section
      ref={setNodeRef}
      id={anchor}
      className={`day ${className} ${isOver ? 'day-over' : ''}`}
      aria-label={title}
    >
      <header className={`dh ${onHeaderClick ? 'dh-click' : ''}`} onClick={onHeaderClick}>
        {arc}
        <h2>{title}</h2>
        {note && <span className="dh-note">{note}</span>}
        {badge && <span className="dh-badge">{badge}</span>}
        <span className="dh-count">{count}</span>
        {action}
      </header>
      {lane ? (
        <div className="day-body">
          <div className="day-mine">{body}</div>
          {lane}
        </div>
      ) : (
        body
      )}
    </section>
  );
}

function TaskRow({ task, context }: { task: Task; context: RowContext }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: task.id });
  return (
    <li
      ref={setNodeRef}
      className={`row task-row ${isDragging || context.pendingId === task.id ? 'row-dragging' : ''}`}
      style={{ transform: CSS.Translate.toString(transform), transition }}
    >
      <button
        ref={setActivatorNodeRef}
        type="button"
        className="grip"
        aria-label={`Move ${task.title}`}
        {...attributes}
        {...listeners}
      />
      <RowContent task={task} context={context} />
    </li>
  );
}

/** The row as shown under the pointer while dragging. */
function RowBody({ task, context }: { task: Task; context: RowContext }) {
  return (
    <li className="row task-row">
      <span className="grip" aria-hidden="true" />
      <RowContent task={task} context={context} />
    </li>
  );
}

function RowContent({ task, context }: { task: Task; context: RowContext }) {
  const { week, view, dispatch } = context;
  const done = task.status === 'done';
  const rule = task.recurringId ? view.recurring.find((r) => r.id === task.recurringId) : undefined;
  const taskHref = href({ name: 'week', week, taskId: task.id });
  const comments = task.comments.length;
  return (
    <>
      <input
        type="checkbox"
        className={task.day ? `check day-${weekdayOf(task.day)}` : 'check'}
        checked={done}
        aria-label={`Done: ${task.title}`}
        onChange={(event) => setDone(dispatch, week, task, event.target.checked)}
      />
      <a className={`row-title ${done ? 'row-done' : ''}`} href={taskHref}>
        {task.title}
      </a>
      <span className="row-meta">
        {task.moves >= 2 && !done && <Chip className="hide-narrow">Moved {task.moves} times</Chip>}
        {rule && (
          <Chip>
            <Arc size={13} day={0} weight={20} mono track={false} />
            {shortLabel(rule.rule)}
          </Chip>
        )}
        {task.projectId && (
          <ProjectSelect
            value={task.projectId}
            projects={view.projects}
            onChange={(projectId) => dispatch({ type: 'task.edit', week, id: task.id, projectId })}
          />
        )}
        {task.assignee && (
          <AgentSelect
            compact
            value={task.assignee}
            agents={view.agents}
            onChange={(assignee) => assign(dispatch, week, task.id, assignee)}
          />
        )}
        {comments > 0 && (
          <span className="row-comments">{comments === 1 ? '1 comment' : `${comments} comments`}</span>
        )}
      </span>
      <a className="btn btn-sm row-more" href={taskHref} aria-label={`More about ${task.title}`}>
        More
      </a>
    </>
  );
}

function AddTask({
  label,
  placeholder,
  onAdd,
  inputRef,
}: {
  label: string;
  placeholder: string;
  onAdd: (title: string) => void;
  inputRef?: RefObject<HTMLInputElement | null>;
}) {
  const [title, setTitle] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onAdd(title);
    setTitle('');
  };
  return (
    <form className="add" onSubmit={submit}>
      <input
        ref={inputRef}
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        placeholder={placeholder}
        aria-label={label}
        enterKeyHint="done"
        {...NO_AUTOFILL}
      />
      {title.trim() && (
        <button type="submit" className="btn btn-sm btn-primary">
          Add
        </button>
      )}
    </form>
  );
}
