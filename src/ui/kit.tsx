/** Small shared pieces of interface. */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { weekdayOf } from '../domain/dates';
import { useApp } from '../app/context';
import { Arc, Loader } from './Arc';

export function useTodayIndex() {
  return weekdayOf(useApp().today);
}

export function Chip({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <span className={`chip ${className}`}>{children}</span>;
}

/**
 * Words that are typed over where they sit. Click them and type: Enter or clicking away saves, Escape puts
 * the old words back, and nothing at all is never saved.
 */
export function Rename({
  value,
  label,
  className = '',
  placeholder,
  allowEmpty = false,
  onSave,
}: {
  value: string;
  label: string;
  className?: string;
  /** Shown while there are no words, for something that may be left without a name. */
  placeholder?: string;
  allowEmpty?: boolean;
  onSave: (value: string) => void;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const cancelled = useRef(false);
  // The words are put in by hand and not by React, so a refresh in the background never fights the typing.
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && document.activeElement !== el) el.textContent = value;
  }, [value]);

  const finish = () => {
    const el = ref.current;
    if (!el) return;
    const clean = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
    const keep = !cancelled.current && (allowEmpty || clean !== '');
    cancelled.current = false;
    // Whatever was typed or pasted, it goes back to holding plain words only.
    el.textContent = keep ? clean : value;
    el.scrollLeft = 0;
    const selection = window.getSelection();
    if (selection && el.contains(selection.anchorNode)) selection.removeAllRanges();
    if (keep && clean !== value) onSave(clean);
  };

  return (
    <span
      ref={ref}
      className={`row-rename ${className}`}
      role="textbox"
      aria-label={value ? `${label}: ${value}` : label}
      data-placeholder={placeholder}
      title={value || !placeholder ? 'Click to rename' : undefined}
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      spellCheck
      enterKeyHint="done"
      onBlur={finish}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          event.currentTarget.blur();
        } else if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          cancelled.current = true;
          event.currentTarget.blur();
        }
      }}
    />
  );
}

/** A row of mutually exclusive choices. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** A modal dialog built on the native element, which handles focus and the Escape key. */
export function Dialog({
  title,
  onClose,
  children,
  className = '',
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={`dialog ${className}`}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === ref.current) onClose();
      }}
    >
      <div className="dialog-body">
        <button type="button" className="dialog-close" aria-label="Close" onClick={onClose}>
          <span aria-hidden="true">×</span>
        </button>
        {children}
      </div>
    </dialog>
  );
}

/** Stops password managers from offering to fill ordinary text fields. */
export const NO_AUTOFILL = {
  autoComplete: 'off',
  'data-1p-ignore': true,
  'data-lpignore': 'true',
  'data-form-type': 'other',
} as const;

/**
 * The Claude Project as a tag you can click to change.
 *
 * The tag shows its own text and lays the real menu over it, invisible. That keeps the menu's text at 16px,
 * which stops iPhones zooming the page when it opens, without making the tag itself any bigger.
 */
export function ProjectSelect({
  value,
  projects,
  onChange,
  prefix = '',
}: {
  value: string | null;
  projects: { id: string; name: string; archived?: boolean }[];
  onChange: (projectId: string | null) => void;
  prefix?: string;
}) {
  const current = projects.find((project) => project.id === value);
  return (
    <label className={`chip chip-select ${value ? '' : 'chip-empty'}`}>
      <span className="sr-only">Claude Project</span>
      <span className="chip-label" aria-hidden="true">
        {current ? `${prefix}${current.name}` : 'No Claude Project'}
      </span>
      <select value={value ?? ''} onChange={(event) => onChange(event.target.value || null)}>
        <option value="">No Claude Project</option>
        {projects
          .filter((project) => !project.archived || project.id === value)
          .map((project) => (
            <option key={project.id} value={project.id}>
              {prefix}
              {project.name}
            </option>
          ))}
      </select>
    </label>
  );
}

/** Who does the task: the person, or one of their agents. */
export function AgentSelect({
  value,
  agents,
  onChange,
  compact = false,
}: {
  value: string | null;
  agents: { id: string; name: string }[];
  onChange: (agentId: string | null) => void;
  compact?: boolean;
}) {
  // Keep showing an agent that has since been removed from the list, so the assignment is not silently lost.
  const options =
    value && !agents.some((agent) => agent.id === value) ? [...agents, { id: value, name: value }] : agents;
  const current = options.find((agent) => agent.id === value);
  const mine = compact ? 'Me' : 'Mine to do';
  return (
    <label className={`chip chip-select ${value ? 'chip-agent' : 'chip-empty'}`}>
      <span className="sr-only">Who does it</span>
      <span className="chip-label" aria-hidden="true">
        {current ? `${compact ? '' : 'Handed to '}${current.name}` : mine}
      </span>
      <select value={value ?? ''} onChange={(event) => onChange(event.target.value || null)}>
        <option value="">{mine}</option>
        {options.map((agent) => (
          <option key={agent.id} value={agent.id}>
            {compact ? '' : 'Handed to '}
            {agent.name}
          </option>
        ))}
      </select>
    </label>
  );
}

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="btn"
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        });
      }}
    >
      {copied ? 'Copied' : label}
    </button>
  );
}

export function PageLoading({ label = 'Loading' }: { label?: string }) {
  const day = useTodayIndex();
  return (
    <div className="page-state" aria-live="polite">
      <Loader size={96} day={day} label={label} />
      <p>{label}</p>
    </div>
  );
}

export function PageError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="page-state" role="alert">
      <h2>Could not load your data</h2>
      <p>{message}</p>
      <div className="actions">
        <button type="button" className="btn btn-primary" onClick={onRetry}>
          Try again
        </button>
        <a className="btn" href="#/settings">
          Check the connection
        </a>
      </div>
    </div>
  );
}

export function PageHeader({
  title,
  sub,
  children,
}: {
  title: string;
  sub?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="page-header">
      <div className="page-title">
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {children}
    </header>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  const day = useTodayIndex();
  return (
    <div className="empty">
      <Arc size={56} day={day} progress={0} />
      <h2>{title}</h2>
      {children && <p>{children}</p>}
    </div>
  );
}
