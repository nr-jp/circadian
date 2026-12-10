/**
 * Stores data as files in a GitHub repository, talking to the GitHub API straight from the browser.
 *
 * Saves use the Git Data API so that a change touching several files lands as one commit, and the branch
 * is only moved forward if nobody else has committed since we read it. If Claude wrote to the repository
 * in between, the update is refused, and the change is re-applied on top of the newer files.
 */
import type { Docs } from '../domain/workspace';
import { StoreError, type DocumentStore, type Snapshot } from './store';

const API = 'https://api.github.com';
const MAX_ATTEMPTS = 5;

export interface GitHubConfig {
  owner: string;
  repo: string;
  branch: string;
  token: string;
}

interface Head {
  commit: string;
  tree: string;
  /** Blob id by path. */
  files: Map<string, string>;
}

const encoder = new TextEncoder();

function toBase64(text: string): string {
  let binary = '';
  for (const byte of encoder.encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(base64: string): string {
  const binary = atob(base64.replace(/\s/g, ''));
  return new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
}

/** The id Git gives a file with this content, so we know it without asking GitHub. */
async function blobId(text: string): Promise<string> {
  const body = encoder.encode(text);
  const header = encoder.encode(`blob ${body.length}\0`);
  const bytes = new Uint8Array(header.length + body.length);
  bytes.set(header);
  bytes.set(body, header.length);
  const digest = await crypto.subtle.digest('SHA-1', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function toError(response: Response): Promise<StoreError> {
  const detail = await response
    .json()
    .then((body: { message?: string }) => body.message ?? '')
    .catch(() => '');
  const limited = response.status === 429 || response.headers.get('x-ratelimit-remaining') === '0';
  if (limited)
    return new StoreError(
      'rate-limit',
      'GitHub is asking us to slow down. Changes will save shortly.',
      response.status,
    );
  switch (response.status) {
    case 401:
      return new StoreError(
        'auth',
        'GitHub did not accept the access token. It may have expired. Paste a new one in Settings, under Access token.',
        401,
      );
    case 403:
      return new StoreError('forbidden', detail || 'The access token is not allowed to do that.', 403);
    case 404:
      return new StoreError(
        'not-found',
        'GitHub could not find that. Check the repository name and the token’s access.',
        404,
      );
    case 409:
    case 422:
      return new StoreError('conflict', detail || 'The repository changed while saving.', response.status);
    default:
      return new StoreError(
        response.status >= 500 ? 'network' : 'unknown',
        detail || `GitHub answered ${response.status}.`,
        response.status,
      );
  }
}

export class GitHubStore implements DocumentStore {
  private readonly blobs = new Map<string, string>();
  private head: Head | null = null;

  constructor(
    private readonly config: GitHubConfig,
    private readonly fetcher: typeof fetch = (input, init) => fetch(input, init),
  ) {}

  private async call<T>(
    method: string,
    path: string,
    body?: unknown,
    tolerate: number[] = [],
  ): Promise<{ status: number; data: T }> {
    let response: Response;
    try {
      response = await this.fetcher(`${API}/repos/${this.config.owner}/${this.config.repo}${path}`, {
        method,
        cache: 'no-store',
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${this.config.token}`,
          'X-GitHub-Api-Version': '2022-11-28',
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new StoreError(
        'network',
        'Could not reach GitHub. Changes are kept and will save when you are back online.',
      );
    }
    if (!response.ok && !tolerate.includes(response.status)) throw await toError(response);
    const data = (response.ok ? await response.json().catch(() => null) : null) as T;
    return { status: response.status, data };
  }

  /** Details of the repository itself, used to check a connection before saving it. */
  async describe(): Promise<{ private: boolean; canWrite: boolean; defaultBranch: string }> {
    const { data } = await this.call<{
      private: boolean;
      default_branch: string;
      permissions?: { push?: boolean };
    }>('GET', '');
    return {
      private: data.private,
      canWrite: data.permissions?.push ?? true,
      defaultBranch: data.default_branch,
    };
  }

  /** The latest commit and its file list, or null for a repository with no commits yet. */
  private async readHead(): Promise<Head | null> {
    const ref = await this.call<{ object: { sha: string } }>(
      'GET',
      `/git/ref/heads/${this.config.branch}`,
      undefined,
      [404, 409],
    );
    if (ref.status !== 200) return null;
    const commit = ref.data.object.sha;
    if (this.head?.commit === commit) return this.head;
    const { data: commitData } = await this.call<{ tree: { sha: string } }>('GET', `/git/commits/${commit}`);
    const { data: tree } = await this.call<{ tree: { path: string; type: string; sha: string }[] }>(
      'GET',
      `/git/trees/${commitData.tree.sha}?recursive=1`,
    );
    const files = new Map(
      tree.tree.filter((node) => node.type === 'blob').map((node) => [node.path, node.sha]),
    );
    this.head = { commit, tree: commitData.tree.sha, files };
    return this.head;
  }

  private async readBlob(id: string): Promise<string> {
    const cached = this.blobs.get(id);
    if (cached !== undefined) return cached;
    const { data } = await this.call<{ content: string }>('GET', `/git/blobs/${id}`);
    const text = fromBase64(data.content);
    this.blobs.set(id, text);
    return text;
  }

  private async readAt(head: Head | null, paths: string[]): Promise<Docs> {
    const entries = await Promise.all(
      paths.map(async (path) => {
        const id = head?.files.get(path);
        return [path, id ? await this.readBlob(id) : null] as const;
      }),
    );
    return Object.fromEntries(entries);
  }

  async read(paths: string[]): Promise<Snapshot> {
    const head = await this.readHead();
    try {
      return { revision: head?.commit ?? 'empty', docs: await this.readAt(head, paths) };
    } catch (error) {
      // A file id we worked out ourselves did not match. Forget what we assumed and read again.
      if (!(error instanceof StoreError) || error.kind !== 'not-found' || !this.head) throw error;
      this.head = null;
      const fresh = await this.readHead();
      return { revision: fresh?.commit ?? 'empty', docs: await this.readAt(fresh, paths) };
    }
  }

  async revision(): Promise<string> {
    const ref = await this.call<{ object: { sha: string } }>(
      'GET',
      `/git/ref/heads/${this.config.branch}`,
      undefined,
      [404, 409],
    );
    return ref.status === 200 ? ref.data.object.sha : 'empty';
  }

  async list(prefix: string): Promise<string[]> {
    const head = await this.readHead();
    return head ? [...head.files.keys()].filter((path) => path.startsWith(prefix)).sort() : [];
  }

  async transact(paths: string[], change: (docs: Docs) => Docs, message: string): Promise<Snapshot> {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const head = await this.readHead();
      if (!head) {
        // The Git Data API cannot write to a repository with no commits, so make the first one.
        await this.call('PUT', '/contents/README.md', {
          message: 'Start Circadian data',
          content: toBase64('# Circadian data\n\nThis repository holds your Circadian tasks and notes.\n'),
          branch: this.config.branch,
        });
        continue;
      }

      const before = await this.readAt(head, paths);
      const changed = Object.entries(change({ ...before })).filter(([path, text]) => before[path] !== text);
      if (!changed.length) return { revision: head.commit, docs: before };

      const { data: tree } = await this.call<{ sha: string }>('POST', '/git/trees', {
        base_tree: head.tree,
        tree: changed.map(([path, text]) =>
          text === null
            ? { path, mode: '100644', type: 'blob', sha: null }
            : { path, mode: '100644', type: 'blob', content: text },
        ),
      });
      const { data: commit } = await this.call<{ sha: string }>('POST', '/git/commits', {
        message,
        tree: tree.sha,
        parents: [head.commit],
      });
      const moved = await this.call(
        'PATCH',
        `/git/refs/heads/${this.config.branch}`,
        { sha: commit.sha, force: false },
        [409, 422],
      );
      if (moved.status !== 200) {
        this.head = null; // someone else committed first; go round again on their version
        continue;
      }

      const files = new Map(head.files);
      for (const [path, text] of changed) {
        if (text === null) {
          files.delete(path);
        } else {
          const id = await blobId(text);
          files.set(path, id);
          this.blobs.set(id, text);
        }
      }
      this.head = { commit: commit.sha, tree: tree.sha, files };
      return { revision: commit.sha, docs: { ...before, ...Object.fromEntries(changed) } };
    }
    throw new StoreError('conflict', 'The repository kept changing while saving. Trying again shortly.');
  }
}
