import { describe, expect, it } from 'vitest';
import { describeRule, nextOccurrence, occurrencesBetween, shortLabel } from './recurrence';
import type { RepeatRule } from './schema';

const rule = (r: Partial<RepeatRule>): RepeatRule => ({
  every: 1,
  unit: 'week',
  weekdays: [],
  ends: { type: 'never' },
  ...r,
});

describe('occurrencesBetween', () => {
  it('repeats every N days', () => {
    expect(
      occurrencesBetween(rule({ unit: 'day', every: 3 }), '2026-12-01', '2026-12-01', '2026-12-10'),
    ).toEqual(['2026-12-01', '2026-12-04', '2026-12-07', '2026-12-10']);
  });

  it('repeats weekly on the weekday it started', () => {
    expect(occurrencesBetween(rule({}), '2026-12-10', '2026-12-14', '2026-12-27')).toEqual([
      '2026-12-17',
      '2026-12-24',
    ]);
  });

  it('skips weeks for every 2 weeks', () => {
    const r = rule({ every: 2 });
    expect(occurrencesBetween(r, '2026-12-11', '2026-12-14', '2026-12-20')).toEqual([]);
    expect(occurrencesBetween(r, '2026-12-11', '2026-12-21', '2026-12-27')).toEqual(['2026-12-25']);
  });

  it('supports several weekdays and never goes before the start', () => {
    const r = rule({ weekdays: [0, 4] });
    expect(occurrencesBetween(r, '2026-12-09', '2026-12-07', '2026-12-20')).toEqual([
      '2026-12-11',
      '2026-12-14',
      '2026-12-18',
    ]);
  });

  it('clamps monthly rules to the end of short months', () => {
    expect(occurrencesBetween(rule({ unit: 'month' }), '2027-01-31', '2027-01-01', '2027-04-30')).toEqual([
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
      '2027-04-30',
    ]);
  });

  it('handles leap days yearly', () => {
    expect(occurrencesBetween(rule({ unit: 'year' }), '2024-02-29', '2025-01-01', '2028-12-31')).toEqual([
      '2025-02-28',
      '2026-02-28',
      '2027-02-28',
      '2028-02-29',
    ]);
  });

  it('stops on an end date or after a count', () => {
    const until = rule({ unit: 'day', ends: { type: 'on', date: '2026-12-03' } });
    expect(occurrencesBetween(until, '2026-12-01', '2026-12-01', '2026-12-31')).toEqual([
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
    ]);
    const twice = rule({ ends: { type: 'after', count: 2 } });
    expect(occurrencesBetween(twice, '2026-12-01', '2026-12-01', '2027-12-31')).toEqual([
      '2026-12-01',
      '2026-12-08',
    ]);
    expect(occurrencesBetween(twice, '2026-12-01', '2026-12-09', '2027-12-31')).toEqual([]);
  });
});

describe('nextOccurrence', () => {
  it('finds the next date after a given day', () => {
    expect(nextOccurrence(rule({}), '2026-12-10', '2026-12-13')).toBe('2026-12-17');
    expect(nextOccurrence(rule({ every: 2 }), '2026-12-11', '2026-12-13')).toBe('2026-12-25');
  });
  it('returns null once a rule has ended', () => {
    expect(
      nextOccurrence(rule({ ends: { type: 'after', count: 1 } }), '2026-12-10', '2026-12-10'),
    ).toBeNull();
  });
});

describe('labels', () => {
  it('reads naturally', () => {
    expect(shortLabel(rule({}))).toBe('Weekly');
    expect(shortLabel(rule({ every: 2 }))).toBe('Every 2 weeks');
    expect(describeRule(rule({}), '2026-12-10')).toBe('Every week on Thursday');
    expect(describeRule(rule({ every: 2, weekdays: [0, 4] }), '2026-12-10')).toBe(
      'Every 2 weeks on Monday and Friday',
    );
    expect(describeRule(rule({ unit: 'month' }), '2026-12-22')).toBe('Every month on the 22nd');
    expect(describeRule(rule({ unit: 'day', every: 3 }), '2026-12-22')).toBe('Every 3 days');
  });
});
