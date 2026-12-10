import { describe, expect, it } from 'vitest';
import { connectionCode, readConnectionCode, type GitHubSession } from './session';

const session: GitHubSession = {
  mode: 'github',
  owner: 'nick',
  repo: 'circadian-data',
  branch: 'main',
  token: 'github_pat_11ABC_def-ghi',
  tokenExpires: '2027-12-10',
};

describe('connection code', () => {
  it('carries a connection to another device and back', () => {
    const code = connectionCode(session);
    expect(code).toMatch(/^circadian-[A-Za-z0-9_-]+$/);
    expect(code).not.toContain(session.token);
    expect(readConnectionCode(`  ${code}\n`)).toEqual(session);
  });

  it('keeps "never expires" and "nobody said" apart', () => {
    expect(readConnectionCode(connectionCode({ ...session, tokenExpires: null }))?.tokenExpires).toBeNull();
    const unknown: GitHubSession = { ...session };
    delete unknown.tokenExpires;
    expect(readConnectionCode(connectionCode(unknown))).not.toHaveProperty('tokenExpires');
  });

  it('refuses anything that is not a code', () => {
    expect(readConnectionCode('')).toBeNull();
    expect(readConnectionCode('github_pat_11ABC')).toBeNull();
    expect(readConnectionCode('circadian-not base64!')).toBeNull();
    expect(readConnectionCode('circadian-' + btoa(JSON.stringify({ v: 1, owner: 'nick' })))).toBeNull();
    expect(readConnectionCode('circadian-' + btoa(JSON.stringify({ ...session, v: 2 })))).toBeNull();
  });
});
