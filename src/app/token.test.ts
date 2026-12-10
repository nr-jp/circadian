import { describe, expect, it } from 'vitest';
import { apply } from '../domain/commands';
import { Workspace, type Docs } from '../domain/workspace';
import { defaultExpiry, newTokenUrl, reminderCommands, reminderDay, retireCommand } from './token';

const at = '2026-12-10T19:00:00.000Z';

function run(docs: Docs, ...commands: Parameters<typeof apply>[1][]): Docs {
  let current = { ...docs };
  for (const command of commands) {
    const ws = new Workspace(current);
    apply(ws, command);
    current = { ...current, ...ws.changes() };
  }
  return current;
}

describe('access token', () => {
  it('builds a link that fills in GitHub’s form', () => {
    const url = new URL(newTokenUrl());
    expect(url.origin + url.pathname).toBe('https://github.com/settings/personal-access-tokens/new');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      name: 'circadian',
      expires_in: '365',
      contents: 'write',
      workflows: 'write',
    });
  });

  it('suggests a year and reminds five days before', () => {
    expect(defaultExpiry('2026-12-10')).toBe('2027-12-10');
    expect(reminderDay('2027-12-10', '2026-12-10')).toBe('2027-12-05');
    // Already inside the last five days: remind today.
    expect(reminderDay('2026-12-12', '2026-12-10')).toBe('2026-12-10');
  });

  it('adds one reminder task in the right week, however often it runs', () => {
    const commands = reminderCommands('2027-03-10', '2026-12-10', at);
    const docs = run({}, ...commands, ...commands);
    const tasks = new Workspace(docs).week('2027-W09').tasks;
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({ id: 'token-2027-03-10', day: '2027-03-05', status: 'open' });
    expect(tasks[0]!.title).toContain('10 March 2027');
    expect(tasks[0]!.comments).toHaveLength(1);
  });

  it('ticks off the old reminder when the token is replaced', () => {
    let docs = run({}, ...reminderCommands('2027-03-10', '2026-12-10', at));
    docs = run(docs, retireCommand('2027-03-10', at));
    expect(new Workspace(docs).week('2027-W09').tasks[0]!.status).toBe('done');
    // A reminder that is no longer there is left alone.
    expect(() => run({}, retireCommand('2027-03-10', at))).not.toThrow();
  });
});
