/** Lists of files in the data repository that screens need before they know what to load. */
import { useEffect, useState } from 'react';
import { isWeekId, shiftWeek, weekIdOf, type WeekId } from '../domain/dates';
import { useApp } from './context';

const WEEKS_BACK = 8;

/** Week files from a couple of months back onwards, which is where anything still open can be. */
export function useRecentWeeks(): WeekId[] | null {
  const { store, today } = useApp();
  const [weeks, setWeeks] = useState<WeekId[] | null>(null);
  const earliest = shiftWeek(weekIdOf(today), -WEEKS_BACK);
  useEffect(() => {
    let cancelled = false;
    store
      .list('weeks/')
      .then(
        (files) =>
          !cancelled &&
          setWeeks(
            files.map((file) => file.slice(6, 14)).filter((week) => isWeekId(week) && week >= earliest),
          ),
      )
      .catch(() => !cancelled && setWeeks([]));
    return () => {
      cancelled = true;
    };
  }, [store, earliest]);
  return weeks;
}

/** Every week that has a file, newest first. Search uses this to reach tasks from any time. */
export function useWeekIds(): WeekId[] | null {
  const { store } = useApp();
  const [weeks, setWeeks] = useState<WeekId[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    store
      .list('weeks/')
      .then(
        (files) =>
          !cancelled &&
          setWeeks(
            files
              .map((file) => file.slice(6, 14))
              .filter(isWeekId)
              .sort()
              .reverse(),
          ),
      )
      .catch(() => !cancelled && setWeeks([]));
    return () => {
      cancelled = true;
    };
  }, [store]);
  return weeks;
}

/** The months that have a capture file, newest first. */
export function useCaptureMonths(): string[] | null {
  const { store } = useApp();
  const [months, setMonths] = useState<string[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    store
      .list('captures/')
      .then(
        (files) =>
          !cancelled &&
          setMonths(
            files
              .map((file) => file.slice(9, 16))
              .filter((month) => /^\d{4}-\d{2}$/.test(month))
              .sort()
              .reverse(),
          ),
      )
      .catch(() => !cancelled && setMonths([]));
    return () => {
      cancelled = true;
    };
  }, [store]);
  return months;
}
