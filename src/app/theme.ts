/** Light by day, dark at dusk. The person can also pin one. */
import { useEffect, useState } from 'react';
import { today, weekdayOf, type ISODate, type Weekday } from '../domain/dates';

export type ThemeChoice = 'auto' | 'light' | 'dark';
const KEY = 'circadian.theme';
const DUSK_HOUR = 18;
const DAWN_HOUR = 6;

export const DAY_COLORS = [
  '#3D5AFE',
  '#00B8F0',
  '#00C98A',
  '#FFB300',
  '#FF6B2C',
  '#F0389A',
  '#8E5CF7',
] as const;

export function loadThemeChoice(): ThemeChoice {
  const saved = localStorage.getItem(KEY);
  return saved === 'light' || saved === 'dark' ? saved : 'auto';
}

export function resolveTheme(choice: ThemeChoice, now: Date): 'light' | 'dark' {
  if (choice !== 'auto') return choice;
  const hour = now.getHours();
  return hour >= DUSK_HOUR || hour < DAWN_HOUR ? 'dark' : 'light';
}

function favicon(weekday: Weekday): string {
  const day = DAY_COLORS[weekday];
  const next = DAY_COLORS[(weekday + 1) % 7];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="20" y1="105" x2="100" y2="15"><stop offset=".15" stop-color="${day}"/><stop offset="1" stop-color="${next}"/></linearGradient></defs><path d="M 101.4 67.3 A 42 42 0 1 1 74.4 20.5" fill="none" stroke="url(#g)" stroke-width="16" stroke-linecap="round"/><circle cx="96.4" cy="39" r="10.5" fill="${next}"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/**
 * Tracks the current date and theme, and paints them onto the page: the weekday sets the brand colour,
 * the hour sets light or dark, and the tab icon follows the day.
 */
export function useClock(): { today: ISODate; theme: ThemeChoice; setTheme: (choice: ThemeChoice) => void } {
  const [now, setNow] = useState(() => new Date());
  const [theme, setThemeState] = useState(loadThemeChoice);

  useEffect(() => {
    const tick = () => setNow(new Date());
    const timer = setInterval(tick, 30_000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);

  const date = today(now);
  const resolved = resolveTheme(theme, now);

  useEffect(() => {
    const weekday = weekdayOf(date);
    const root = document.documentElement;
    root.dataset.theme = resolved;
    root.dataset.day = String(weekday);
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', resolved === 'dark' ? '#0E0E12' : '#FFFFFF');
    document.querySelector<HTMLLinkElement>('link[rel="icon"]')?.setAttribute('href', favicon(weekday));
  }, [date, resolved]);

  const setTheme = (choice: ThemeChoice) => {
    localStorage.setItem(KEY, choice);
    setThemeState(choice);
  };

  return { today: date, theme, setTheme };
}
