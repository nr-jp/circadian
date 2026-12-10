/** A small hash router. Hash URLs work on any static host with no server rules. */
import { useSyncExternalStore } from 'react';
import { isWeekId, type WeekId } from '../domain/dates';

export type Route =
  | { name: 'week'; week: WeekId | 'current'; taskId?: string }
  | { name: 'captures' }
  | { name: 'projects' }
  | { name: 'project'; id: string }
  | { name: 'settings' }
  | { name: 'install' }
  | { name: 'setup' };

export function parseRoute(hash: string): Route {
  const [first = '', second = '', third = '', fourth = ''] = hash
    .replace(/^#\/?/, '')
    .split('/')
    .map(decodeURIComponent);
  switch (first) {
    case 'week':
      return {
        name: 'week',
        week: isWeekId(second) ? second : 'current',
        taskId: third === 'task' && fourth ? fourth : undefined,
      };
    // The inbox and the capture log were merged into Captures; old links still work.
    case 'inbox':
    case 'log':
    case 'captures':
      return { name: 'captures' };
    case 'projects':
    case 'settings':
    case 'install':
    case 'setup':
      return { name: first };
    case 'project':
      return second ? { name: 'project', id: second } : { name: 'projects' };
    default:
      return { name: 'week', week: 'current' };
  }
}

export function href(route: Route): string {
  switch (route.name) {
    case 'week':
      return `#/week/${route.week}${route.taskId ? `/task/${encodeURIComponent(route.taskId)}` : ''}`;
    case 'project':
      return `#/project/${encodeURIComponent(route.id)}`;
    default:
      return `#/${route.name}`;
  }
}

export function navigate(route: Route, options: { replace?: boolean } = {}): void {
  if (options.replace) window.location.replace(href(route));
  else window.location.hash = href(route);
}

const subscribe = (listener: () => void) => {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
};

export function useHash(): string {
  return useSyncExternalStore(subscribe, () => window.location.hash);
}
