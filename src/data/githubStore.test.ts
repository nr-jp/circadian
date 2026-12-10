import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { GitHubStore } from './githubStore';

/** A tiny in-memory stand-in for the parts of the GitHub API the store uses. */
function fakeGitHub() {
  const blobs = new Map<string, string>();
  const trees = new Map<string, Map<string, string>>();
  const commits = new Map<string, { tree: string; parent: string | null }>();
  const calls: string[] = [];
  let head: string | null = null;
  let counter = 0;

  const id = () => (++counter).toString(16).padStart(40, '0');
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
  const gitId = (text: string) =>
    createHash('sha1')
      .update(`blob ${Buffer.byteLength(text)}\0`)
      .update(text)
      .digest('hex');
  const filesAtHead = () => new Map(head ? trees.get(commits.get(head)!.tree) : []);
  const commit = (files: Map<string, string>) => {
    const tree = id();
    trees.set(tree, files);
    const sha = id();
    commits.set(sha, { tree, parent: head });
    head = sha;
  };

  const handler: typeof fetch = async (input, init) => {
    const url = String(input).replace('https://api.github.com/repos/o/r', '');
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push(`${method} ${url}`);
    if (method === 'GET' && url === '/git/ref/heads/main')
      return head ? json(200, { object: { sha: head } }) : json(409, { message: 'Git Repository is empty.' });
    if (method === 'GET' && url.startsWith('/git/commits/'))
      return json(200, { tree: { sha: commits.get(url.slice(13))!.tree } });
    if (method === 'GET' && url.startsWith('/git/trees/')) {
      const files = trees.get(url.slice(11).split('?')[0]!)!;
      return json(200, { tree: [...files].map(([path, sha]) => ({ path, type: 'blob', sha })) });
    }
    if (method === 'GET' && url.startsWith('/git/blobs/')) {
      const text = blobs.get(url.slice(11));
      return text === undefined
        ? json(404, {})
        : json(200, { content: Buffer.from(text).toString('base64') });
    }
    if (method === 'PUT' && url.startsWith('/contents/')) {
      const text = Buffer.from(body.content, 'base64').toString();
      blobs.set(gitId(text), text);
      commit(new Map([[url.slice(10), gitId(text)]]));
      return json(201, {});
    }
    if (method === 'POST' && url === '/git/trees') {
      const files = new Map(trees.get(body.base_tree));
      for (const node of body.tree as { path: string; sha?: null; content?: string }[]) {
        if (node.sha === null) files.delete(node.path);
        else {
          blobs.set(gitId(node.content!), node.content!);
          files.set(node.path, gitId(node.content!));
        }
      }
      const sha = id();
      trees.set(sha, files);
      return json(201, { sha });
    }
    if (method === 'POST' && url === '/git/commits') {
      const sha = id();
      commits.set(sha, { tree: body.tree, parent: body.parents[0] });
      return json(201, { sha });
    }
    if (method === 'PATCH' && url === '/git/refs/heads/main') {
      if (commits.get(body.sha)!.parent !== head)
        return json(422, { message: 'Update is not a fast forward' });
      head = body.sha;
      return json(200, {});
    }
    return json(500, { message: `Unhandled ${method} ${url}` });
  };

  return {
    handler,
    calls,
    /** A commit made by someone else, such as Claude. */
    writeElsewhere(path: string, text: string) {
      const files = filesAtHead();
      blobs.set(gitId(text), text);
      files.set(path, gitId(text));
      commit(files);
    },
    file: (path: string) => blobs.get(filesAtHead().get(path) ?? '') ?? null,
    commitCount: () => commits.size,
  };
}

const config = { owner: 'o', repo: 'r', branch: 'main', token: 't' };

describe('GitHubStore', () => {
  it('starts an empty repository and saves several files as one commit', async () => {
    const github = fakeGitHub();
    const store = new GitHubStore(config, github.handler);
    const saved = await store.transact(
      ['a.json', 'dir/b.json'],
      () => ({ 'a.json': '1', 'dir/b.json': 'två' }),
      'Save',
    );
    expect(saved.docs).toEqual({ 'a.json': '1', 'dir/b.json': 'två' });
    expect(github.file('dir/b.json')).toBe('två');
    expect(github.commitCount()).toBe(2); // the first commit that starts the repository, then ours
  });

  it('re-applies a change when someone else commits first', async () => {
    const github = fakeGitHub();
    github.writeElsewhere('list.json', '["one"]');
    const store = new GitHubStore(config, github.handler);
    let attempts = 0;
    const saved = await store.transact(
      ['list.json'],
      (docs) => {
        if (attempts++ === 0) github.writeElsewhere('list.json', '["one","claude"]');
        return { 'list.json': JSON.stringify([...JSON.parse(docs['list.json']!), 'mine']) };
      },
      'Add mine',
    );
    expect(attempts).toBe(2);
    expect(saved.docs['list.json']).toBe('["one","claude","mine"]');
    expect(github.file('list.json')).toBe('["one","claude","mine"]');
  });

  it('does not commit when nothing changed, and deletes files set to null', async () => {
    const github = fakeGitHub();
    github.writeElsewhere('a.json', '1');
    const store = new GitHubStore(config, github.handler);
    const before = github.commitCount();
    await store.transact(['a.json'], (docs) => ({ 'a.json': docs['a.json']! }), 'No-op');
    expect(github.commitCount()).toBe(before);
    await store.transact(['a.json'], () => ({ 'a.json': null }), 'Delete');
    expect(github.file('a.json')).toBeNull();
    expect(await store.list('')).toEqual([]);
  });

  it('knows the ids of files it just wrote, so reading them back costs one request', async () => {
    const github = fakeGitHub();
    github.writeElsewhere('a.json', '1');
    const store = new GitHubStore(config, github.handler);
    await store.transact(['a.json'], () => ({ 'a.json': '2' }), 'Save');
    github.calls.length = 0;
    expect((await store.read(['a.json'])).docs['a.json']).toBe('2');
    expect(github.calls).toEqual(['GET /git/ref/heads/main']);
  });

  it('explains a rejected token', async () => {
    const store = new GitHubStore(config, async () => new Response('{}', { status: 401 }));
    await expect(store.read(['a.json'])).rejects.toMatchObject({ kind: 'auth' });
  });
});
