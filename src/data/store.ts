/**
 * The storage port. Everything above this line is unaware of where data lives.
 *
 * Today the only real adapter is a person's private GitHub repository. Moving to a hosted database means
 * writing one more class that implements this interface. Nothing in the domain or the screens changes.
 */
import type { Docs } from '../domain/workspace';

export interface Snapshot {
  /** Identifies the version of the data that was read. Changes whenever anything is saved. */
  revision: string;
  docs: Docs;
}

export interface DocumentStore {
  /** Reads files at the latest revision. Missing files come back as `null`. */
  read(paths: string[]): Promise<Snapshot>;

  /**
   * Reads `paths`, hands them to `change`, and saves what it returns as a single atomic change.
   * If someone else saved in the meantime, the whole thing runs again on the newer files, so `change`
   * must be a pure function. Resolves with the contents of `paths` after the save.
   */
  transact(paths: string[], change: (docs: Docs) => Docs, message: string): Promise<Snapshot>;

  /** A cheap way to ask "has anything changed?". */
  revision(): Promise<string>;

  /** Paths of the files inside a folder. */
  list(prefix: string): Promise<string[]>;
}

export type StoreErrorKind =
  | 'auth' // the token is missing, wrong or expired
  | 'forbidden' // the token is valid but may not do this
  | 'not-found'
  | 'conflict' // lost a race with another writer too many times
  | 'rate-limit'
  | 'network'
  | 'unknown';

export class StoreError extends Error {
  constructor(
    readonly kind: StoreErrorKind,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'StoreError';
  }
}

/** Worth trying again later without the person doing anything. */
export function isTransient(error: unknown): boolean {
  return error instanceof StoreError
    ? error.kind === 'network' || error.kind === 'rate-limit' || error.kind === 'conflict'
    : false;
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.';
}
