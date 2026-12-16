/** The week board: Unsorted on top, then a section per day. Tasks drag between them. */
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
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type RefObject,
  type SyntheticEvent,
} from 'react';
import { flushSync } from 'react-dom';
import { addTask, assign, moveTask, setDone, type Dispatch } from '../app/actions';
import { useApp, useData, useDispatch } from '../app/context';
import { href } from '../app/router';
import { missingOccurrences, staleOccurrences } from '../domain/commands';
import { lineKey } from '../domain/dividers';
import { newId } from '../domain/ids';
import {
  addDays,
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
  type WeekId,
} from '../domain/dates';
import { shortLabel } from '../domain/recurrence';
import type { CalendarEvent, Divider, Task } from '../domain/schema';
import {
  dayRows,
  handOffState,
  nextDay,
  rowKey,
  weekView,
  wrapUpPlan,
  type DayRow,
  type DayView,
} from '../domain/selectors';
import { paths, type Workspace } from '../domain/workspace';
import { Arc } from './Arc';
import { Cheer } from './Cheer';
import { HandOffButton } from './HandOff';
import {
  AgentSelect,
  Chip,
  NO_AUTOFILL,
  PageError,
  PageHeader,
  PageLoading,
  ProjectSelect,
  Rename,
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

/** Prefer the row under the pointer, then the list under it, then whatever is nearest (for keyboards). */
const collision: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  const rows = hits.filter((hit) => !String(hit.id).includes(':'));
  return rows.length ? rows : hits.length ? hits : closestCenter(args);
};

interface RowContext {
  week: WeekId;
  today: ISODate;
  view: Workspace;
  dispatch: Dispatch;
  /** Keeps a task that was just ticked in its place for a moment before it sinks to the bottom of its day. */
  hold: (id: string) => void;
}

/** How long a ticked task keeps its place, so its tick-off moment plays where the person is looking. */
const SETTLE_MS = 950;

/** Runs a change that reorders rows, letting the browser slide them to their new places where it can. */
function settle(change: () => void): void {
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (calm || typeof document.startViewTransition !== 'function') change();
  else document.startViewTransition(() => flushSync(change));
}

/** A name the browser can follow a row by while it moves. Task ids may start with a digit; names may not. */
const rowName = (id: string) => `task-${id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;

export function WeekPage({ week, taskId }: { week: WeekId; taskId?: string }) {
  const { today } = useApp();
  const dispatch = useDispatch();
  const todayIndex = useTodayIndex();
  const current = weekIdOf(today);
  const data = useData([paths.week(week), paths.recurring, paths.projects, paths.events, paths.agents]);
  const [wrapping, setWrapping] = useState(false);
  const [dragging, setDragging] = useState<string | null>(null);
  const [shown, setShown] = useState<Record<ISODate, boolean>>({});
  const addRef = useRef<HTMLInputElement>(null);

  // Finished tasks sink to the bottom of their day. One that was just ticked is held in place first.
  const [holding, setHolding] = useState<ReadonlySet<string>>(() => new Set());
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach(clearTimeout);
  }, []);
  const hold = useCallback((id: string) => {
    setHolding((held) => new Set(held).add(id));
    const timer = setTimeout(() => {
      timers.current.delete(timer);
      settle(() =>
        setHolding((held) => {
          const next = new Set(held);
          next.delete(id);
          return next;
        }),
      );
    }, SETTLE_MS);
    timers.current.add(timer);
  }, []);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  // Recurring tasks appear in a week the first time it is opened, for this week and later ones only.
  const { ready, view: workspace } = data;
  useEffect(() => {
    const waiting = () =>
      missingOccurrences(workspace, week).length || staleOccurrences(workspace, week).length;
    if (ready && week >= current && waiting()) dispatch({ type: 'week.materialize', week });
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

  const planned = weekView(workspace, week);
  // Every list as it is shown: tasks in their chunks, finished ones at the bottom of each, lines between.
  const rowsOf = (tasks: Task[]) => dayRows(tasks, planned.dividers, holding);
  const tasksIn = (rows: DayRow[]) => rows.flatMap((row) => (row.kind === 'task' ? [row.task] : []));
  const lists = [
    { day: null as ISODate | null, stored: planned.unsorted, rows: rowsOf(planned.unsorted) },
    ...planned.days.map((day) => ({
      day: day.date as ISODate | null,
      stored: day.tasks,
      rows: rowsOf(day.tasks),
    })),
  ];
  const rowsFor = (day: ISODate | null) => lists.find((list) => list.day === day)?.rows ?? [];
  /** Whether a task is in the finished pile at the bottom of its day. */
  const sunk = (task: Task) => task.status === 'done' && !holding.has(task.id);
  const view = {
    ...planned,
    unsorted: tasksIn(rowsFor(null)),
    days: planned.days.map((day) => ({ ...day, tasks: tasksIn(rowsFor(day.date)) })),
  };
  const plan = wrapUpPlan(workspace, week);
  const left = plan.moving.length + plan.recurring.length;
  const isPast = week < current;
  const wrapTarget = isPast ? current : shiftWeek(week, 1);
  const showBanner = left > 0 && (isPast || (week === current && todayIndex >= 4));
  const context: RowContext = { week, today, view: workspace, dispatch, hold };
  const dragged = lists.flatMap((list) => list.rows).find((row) => rowKey(row) === dragging);
  const synced = workspace.events.syncedAt;

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDragging(null);
    if (!over) return;
    const id = String(active.id);
    const target = String(over.id);
    const home = lists.find((list) => list.rows.some((row) => rowKey(row) === id));
    const moved = home?.rows.find((row) => rowKey(row) === id);
    if (!home || !moved) return;
    if (target === 'week:next' || target === 'week:prev') {
      if (moved.kind === 'task')
        moveTask(dispatch, week, id, { unsortedIn: shiftWeek(week, target === 'week:next' ? 1 : -1) });
      return;
    }
    // Where it lands: a list, and a place among that list's other rows.
    const onList = target.startsWith('bucket:');
    const dest = onList
      ? lists.find((list) => bucketId(list.day) === target)
      : lists.find((list) => list.rows.some((row) => rowKey(row) === target));
    if (!dest || target === id) return;
    const rest = dest.rows.filter((row) => row !== moved);
    let index = rest.length;
    if (!onList) {
      const from = dest === home ? dest.rows.indexOf(moved) : -1;
      const to = dest.rows.findIndex((row) => rowKey(row) === target);
      // Dragging down within a list lands after the row you drop on; otherwise before it.
      index = rest.findIndex((row) => rowKey(row) === target) + (from >= 0 && from < to ? 1 : 0);
    }
    if (dest === home && home.rows.indexOf(moved) === index) return;
    const above = rest[index - 1];
    const below = rest[index];

    // Finished tasks sit in a pile at the bottom of the day, out of the chunks. Only what is still to do
    // has a place among the lines.
    const toDo = (row: DayRow | undefined): row is DayRow & { kind: 'task' } =>
      row?.kind === 'task' && !sunk(row.task);

    if (moved.kind === 'divider') {
      // A line needs something still to do on each side of it, in whichever day it is dropped.
      if (!toDo(above) || !toDo(below)) return;
      dispatch({ type: 'divider.move', week, id: moved.divider.id, before: below.task.id });
      return;
    }

    // Where the task goes in the day as stored, which also holds the finished tasks the list has sunk.
    let before: string | null = null;
    let under: string | undefined;
    if (above?.kind === 'divider') {
      // Dropped right under a line: the task becomes the first of that chunk.
      if (above.divider.before === id) return;
      before = above.divider.before;
      under = above.divider.id;
    } else if (toDo(above)) {
      // Dropped under a task: it follows that task, in the same chunk, whatever comes after.
      const others = dest.stored.filter((task) => task.id !== id);
      before = others[others.findIndex((task) => task.id === above.task.id) + 1]?.id ?? null;
    } else if (!above && toDo(below)) {
      // Dropped at the top. If a line is waiting out of sight above the first task, the new task takes
      // that task's place under it, so the line does not show up between them.
      before = below.task.id;
      under = planned.dividers.find((line) => line.before === below.task.id)?.id;
    }
    moveTask(dispatch, week, id, dest.day ? { day: dest.day } : { unsortedIn: week }, before, under);
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collision}
      onDragStart={(event) => setDragging(String(event.active.id))}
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

      <Section
        id={UNSORTED}
        title="Unsorted"
        note="No day yet. Drag onto a day when you know."
        count={view.unsorted.length ? `${view.unsorted.length} open` : ''}
        rows={rowsFor(null)}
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
        return (
          <DaySection
            key={day.date}
            day={day}
            rows={rowsFor(day.date)}
            isToday={isToday}
            collapsed={collapsed}
            onToggle={() => setShown({ ...shown, [day.date]: collapsed })}
            inputRef={isToday ? addRef : undefined}
            context={context}
          />
        );
      })}

      <DragOverlay>
        {dragged && (
          <ul className="rows overlay">
            {dragged.kind === 'task' ? (
              <RowBody task={dragged.task} context={context} />
            ) : (
              <DividerBody divider={dragged.divider} />
            )}
          </ul>
        )}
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
  rows,
  isToday,
  collapsed,
  onToggle,
  inputRef,
  context,
}: {
  day: DayView;
  rows: DayRow[];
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
      count={countLabel(day.open, day.done)}
      rows={collapsed ? [] : rows}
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
  count: string;
  rows: DayRow[];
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
  rows,
  events = [],
  context,
  action,
  onHeaderClick,
  children,
}: SectionProps) {
  const { setNodeRef, isOver } = useDroppable({ id });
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
      <SortableContext items={rows.map(rowKey)} strategy={verticalListSortingStrategy}>
        <ul className="rows">
          {rows.map((row, index) =>
            row.kind === 'divider' ? (
              <DividerRow key={rowKey(row)} divider={row.divider} context={context} />
            ) : (
              <TaskRow
                key={row.task.id}
                task={row.task}
                context={context}
                // A line can go in between two tasks that are both still to do.
                onDivide={
                  stillToDo(row) && stillToDo(rows[index - 1])
                    ? () =>
                        context.dispatch({
                          type: 'divider.add',
                          week: context.week,
                          id: newId(),
                          before: row.task.id,
                        })
                    : undefined
                }
              />
            ),
          )}
        </ul>
      </SortableContext>
      {children}
    </section>
  );
}

/** Whether a row is a task that has not been finished. Lines only go between these. */
const stillToDo = (row: DayRow | undefined) => row?.kind === 'task' && row.task.status !== 'done';

/**
 * A line between two tasks, splitting the day into chunks. It can be named, dragged to another gap in its
 * day, or removed. It is not a task: there is nothing to tick.
 */
function DividerRow({ divider, context }: { divider: Divider; context: RowContext }) {
  const { week, dispatch } = context;
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: lineKey(divider.id) });
  const name = divider.label ? `Divider: ${divider.label}` : 'Divider';
  // The whole line can be grabbed, not only its handle. Its name and Remove stay ordinary controls:
  // pressing on those types or clicks, and never starts a drag.
  const grab = Object.fromEntries(
    Object.entries(listeners ?? {})
      .filter(([event]) => event !== 'onKeyDown')
      .map(([event, start]) => [
        event,
        (press: SyntheticEvent) => {
          const on = press.target;
          if (on instanceof Element && on.closest('[contenteditable], .divider-remove')) return;
          start(press);
        },
      ]),
  );
  return (
    <li
      ref={setNodeRef}
      className={`divider ${isDragging ? 'row-dragging' : ''}`}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      aria-label={name}
      {...grab}
      // A tap anywhere on the band starts naming it, which also brings up Remove on a touch screen.
      onClick={(event) => {
        if (event.target instanceof HTMLElement && !event.target.closest('button, [contenteditable]'))
          event.currentTarget.querySelector<HTMLElement>('.divider-name')?.focus();
      }}
    >
      <button
        ref={setActivatorNodeRef}
        type="button"
        className="grip"
        aria-label={`Move ${name.toLowerCase()}`}
        {...attributes}
        {...listeners}
      />
      <Rename
        value={divider.label ?? ''}
        label="Divider name"
        className="divider-name"
        placeholder="Name"
        allowEmpty
        onSave={(label) => dispatch({ type: 'divider.label', week, id: divider.id, label })}
      />
      <span className="divider-line" aria-hidden="true" />
      <button
        type="button"
        className="divider-remove"
        onClick={() => dispatch({ type: 'divider.remove', week, id: divider.id })}
      >
        Remove
      </button>
    </li>
  );
}

/** The line as shown under the pointer while dragging. */
function DividerBody({ divider }: { divider: Divider }) {
  return (
    <li className="divider">
      <span className="grip" aria-hidden="true" />
      {divider.label && <span className="divider-name">{divider.label}</span>}
      <span className="divider-line" aria-hidden="true" />
    </li>
  );
}

function TaskRow({ task, context, onDivide }: { task: Task; context: RowContext; onDivide?: () => void }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: task.id });
  // The gap above a row offers a line only once the pointer has rested there, so sweeping down the list
  // neither flashes it nor adds one by accident.
  const rested = useRef(0);
  return (
    <li
      ref={setNodeRef}
      className={`row task-row ${isDragging ? 'row-dragging' : ''} ${task.status === 'done' ? 'row-is-done' : ''}`}
      style={{
        transform: CSS.Translate.toString(transform),
        transition,
        viewTransitionName: rowName(task.id),
      }}
    >
      {onDivide && (
        <button
          type="button"
          className="divide"
          tabIndex={-1}
          aria-label={`Add a divider above ${task.title}`}
          onPointerEnter={() => (rested.current = Date.now())}
          onClick={() => Date.now() - rested.current > 250 && onDivide()}
        >
          <span>+ Divider</span>
        </button>
      )}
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
    <li className={`row task-row ${task.status === 'done' ? 'row-is-done' : ''}`}>
      <span className="grip" aria-hidden="true" />
      <RowContent task={task} context={context} />
    </li>
  );
}

function RowContent({ task, context }: { task: Task; context: RowContext }) {
  const { week, today, view, dispatch, hold } = context;
  const done = task.status === 'done';
  const rule = task.recurringId ? view.recurring.find((r) => r.id === task.recurringId) : undefined;
  const taskHref = href({ name: 'week', week, taskId: task.id });
  const comments = task.comments.length;
  const next = nextDay(task, week, today);
  const nextName =
    next === today
      ? 'today'
      : next === addDays(today, 1)
        ? 'tomorrow'
        : `${WEEKDAY_NAMES[weekdayOf(next)]} ${formatDayMonth(next)}`;
  // Counts the ticks, so ticking again replays the moment from the start.
  const [cheer, setCheer] = useState(0);
  useEffect(() => {
    if (!cheer) return;
    const timer = setTimeout(() => setCheer(0), 1100);
    return () => clearTimeout(timer);
  }, [cheer]);
  return (
    <>
      <span className="check-wrap">
        <input
          type="checkbox"
          className={task.day ? `check day-${weekdayOf(task.day)}` : 'check'}
          checked={done}
          aria-label={`Done: ${task.title}`}
          onChange={(event) => {
            if (event.target.checked) {
              setCheer((count) => count + 1);
              hold(task.id);
            }
            setDone(dispatch, week, task, event.target.checked);
          }}
        />
        {cheer > 0 && <Cheer key={cheer} day={weekdayOf(task.day ?? today)} />}
      </span>
      {/* The name is renamed where it sits. "More" opens the whole task. */}
      <Rename
        value={task.title}
        label="Task name"
        className={`row-title ${done ? 'row-done' : ''}`}
        onSave={(title) => dispatch({ type: 'task.edit', week, id: task.id, title })}
      />
      <span className="row-meta">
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
        {task.assignee && handOffState(task) === 'needsYou' && <span className="pill-needs">Needs you</span>}
        {comments > 0 && (
          <span className="row-comments">{comments === 1 ? '1 comment' : `${comments} comments`}</span>
        )}
      </span>
      {!done && !task.assignee && (
        <HandOffButton task={task} week={week} agents={view.agents} today={today} className="row-hand" />
      )}
      {!done && (
        <button
          type="button"
          className="btn btn-sm btn-icon row-next"
          title={`Move to ${nextName}`}
          aria-label={`Move to ${nextName}: ${task.title}`}
          onClick={() => moveTask(dispatch, week, task.id, { day: next })}
        >
          {/* From where it is now (the dot), across and down to the next day. Not a plain down arrow, which reads as "download". */}
          <svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true">
            <circle cx="3.6" cy="4.6" r="1.7" fill="currentColor" />
            <path
              d="M7.6 4.6h2.2a3 3 0 0 1 3 3v6.6M9.6 11.2l3.2 3.2 3.2-3.2"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      )}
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
