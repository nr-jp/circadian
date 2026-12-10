import { describe, expect, it } from 'vitest';
import { addDays, formatWeekRange, isWeekId, shiftWeek, weekDays, weekIdOf, weekdayOf } from './dates';

describe('ISO weeks', () => {
  it('numbers weeks the ISO way', () => {
    expect(weekIdOf('2026-12-09')).toBe('2026-W50');
    expect(weekIdOf('2026-01-01')).toBe('2026-W01');
    expect(weekIdOf('2027-01-03')).toBe('2026-W53'); // 2026 has 53 weeks
    expect(weekIdOf('2027-01-04')).toBe('2027-W01');
    expect(weekIdOf('2024-12-30')).toBe('2025-W01'); // a Monday in December that belongs to next year
    expect(weekIdOf('2021-01-03')).toBe('2020-W53');
  });

  it('lists a week Monday to Sunday', () => {
    const days = weekDays('2026-W50');
    expect(days[0]).toBe('2026-12-07');
    expect(days[6]).toBe('2026-12-13');
    expect(days.map(weekdayOf)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it('round-trips every day of a decade', () => {
    for (let date = '2020-01-01'; date < '2030-01-01'; date = addDays(date, 1)) {
      const week = weekIdOf(date);
      expect(isWeekId(week)).toBe(true);
      expect(weekDays(week)).toContain(date);
    }
  });

  it('moves across year boundaries', () => {
    expect(shiftWeek('2026-W53', 1)).toBe('2027-W01');
    expect(shiftWeek('2027-W01', -1)).toBe('2026-W53');
    expect(shiftWeek('2026-W50', 1)).toBe('2026-W51');
  });

  it('describes a week in words', () => {
    expect(formatWeekRange('2026-W50')).toBe('7 to 13 December 2026');
    expect(formatWeekRange('2026-W53')).toBe('28 December to 3 January 2027');
  });
});
