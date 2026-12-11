/** The frame around every screen: sidebar on wide screens, tab bar on phones, and the save status. */
import type { ReactNode } from 'react';
import { useApp, useData, useEngine } from '../app/context';
import { href, navigate, type Route } from '../app/router';
import { useTokenReminder } from '../app/useTokenReminder';
import { paths } from '../domain/workspace';
import { Loader, Lockup } from './Arc';
import { useTodayIndex } from './kit';
import { SearchBar } from './Search';

function SyncStatus() {
  const { engine } = useApp();
  const { sync, pending } = useEngine();
  const day = useTodayIndex();
  if (sync === 'saving') {
    return (
      <p className="sync" aria-live="polite">
        <Loader size={16} day={day} label="Saving" /> Saving
      </p>
    );
  }
  if (sync === 'waiting') {
    return (
      <p className="sync sync-waiting" aria-live="polite">
        Offline. {pending} {pending === 1 ? 'change' : 'changes'} waiting.{' '}
        <button type="button" className="link" onClick={() => engine.retry()}>
          Retry
        </button>
      </p>
    );
  }
  return <p className="sync muted">All changes saved</p>;
}

export function Shell({ route, children }: { route: Route; children: ReactNode }) {
  const { engine } = useApp();
  const { error } = useEngine();
  const day = useTodayIndex();
  useTokenReminder();
  const { view } = useData([paths.inbox, paths.projects]);
  const waiting = view.inbox.length;
  const projects = view.projects.filter((p) => !p.archived);
  const is = (name: Route['name']) => (route.name === name ? 'page' : undefined);

  const add = () => {
    navigate({ name: 'week', week: 'current' });
    setTimeout(() => window.dispatchEvent(new Event('circadian:add')), 80);
  };

  return (
    <div className="shell">
      <nav className="sidebar" aria-label="Main">
        <a className="brand" href={href({ name: 'week', week: 'current' })}>
          <Lockup day={day} />
        </a>
        <SearchBar route={route} shortcut />
        <a className="nav" aria-current={is('week')} href={href({ name: 'week', week: 'current' })}>
          Week
        </a>
        <a className="nav" aria-current={is('captures')} href={href({ name: 'captures' })}>
          Captures
          {waiting > 0 && <span className="count">{waiting} to confirm</span>}
        </a>
        <h2 className="nav-heading">Claude Projects</h2>
        {projects.map((project) => (
          <a
            key={project.id}
            className="nav"
            aria-current={route.name === 'project' && route.id === project.id ? 'page' : undefined}
            href={href({ name: 'project', id: project.id })}
          >
            {project.name}
          </a>
        ))}
        <div className="sidebar-foot">
          <SyncStatus />
          <a className="nav" aria-current={is('settings')} href={href({ name: 'settings' })}>
            Settings
          </a>
        </div>
      </nav>

      <main className="main">
        {(route.name === 'week' || route.name === 'search') && (
          <SearchBar route={route} className="search-phone" />
        )}
        {error && (
          <div className="banner banner-error" role="alert">
            <p>
              <strong>A change could not be saved.</strong> {error}
            </p>
            <button type="button" className="btn" onClick={() => engine.dismissError()}>
              Dismiss
            </button>
          </div>
        )}
        {children}
      </main>

      <nav className="tabbar" aria-label="Tabs">
        <a aria-current={is('week')} href={href({ name: 'week', week: 'current' })}>
          Week
        </a>
        <a aria-current={is('captures')} href={href({ name: 'captures' })}>
          Captures{waiting > 0 ? ` ${waiting}` : ''}
        </a>
        <button type="button" className="tab-add" aria-label="Add task" onClick={add}>
          +
        </button>
        <a
          aria-current={route.name === 'projects' || route.name === 'project' ? 'page' : undefined}
          href={href({ name: 'projects' })}
        >
          Projects
        </a>
        <a aria-current={is('settings')} href={href({ name: 'settings' })}>
          Settings
        </a>
      </nav>
    </div>
  );
}
