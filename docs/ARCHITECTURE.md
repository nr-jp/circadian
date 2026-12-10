# Architecture

Circadian is built so that where the data lives is a detail. Today that is a private GitHub repository per
person. The same code is meant to move to a hosted API and database by replacing one class.

```
 screens (src/ui)
     │  read a Workspace, dispatch Commands
 engine (src/app/engine.ts)        optimistic view, ordered queue, retry, offline
     │  DocumentStore port (src/data/store.ts)
 ┌───┴───────────────┬──────────────────────┐
 GitHubStore         LocalStore             (your API here)
 a private repo      this browser only
```

## The four layers

**Domain (`src/domain`).** Pure TypeScript with no browser or network code.

- `dates.ts`: calendar dates as `YYYY-MM-DD` strings and ISO weeks as `2026-W50`, computed in UTC so a date
  never shifts with time zone or daylight saving.
- `schema.ts`: the shape of every stored file, validated with zod on every read. Claude writes these files
  too, so one malformed item is dropped rather than breaking the file.
- `recurrence.ts`: "every N days, weeks, months or years".
- `commands.ts`: every change a person can make, as plain serialisable data, plus `apply`, which applies one
  to a workspace. `apply` is pure and safe to run twice.
- `workspace.ts`: a typed view over a set of files that remembers what it changed.
- `selectors.ts`: the questions screens ask (the week as days, the wrap-up plan).

**Data (`src/data`).** `DocumentStore` is the only thing the rest of the app knows about storage. It has four
methods: `read`, `transact`, `revision` and `list`. `transact` is read, change, save as one atomic step, and
re-runs the change if someone else saved first.

**App (`src/app`).** The engine shows a change immediately, queues it, and saves in order in the background.
What a screen sees is always the last saved files plus every queued command applied on top. The queue is
kept in local storage, so work done offline survives a reload and saves when the connection returns.

**UI (`src/ui`).** React components. They read from a `Workspace` and call `dispatch(command)`. They never
touch storage.

## Why commands

A command such as `{ type: 'task.move', id, day }` says what the person meant, not what the file should look
like. That gives three things for free:

1. **Conflicts resolve themselves.** If Claude committed while a save was in flight, GitHub refuses the save.
   The store reads the newer files and applies the same command again. Nothing is overwritten.
2. **Offline works.** Commands are data, so they can wait in a queue.
3. **A server can take over.** The same commands can be posted to an API instead.

## How the GitHub adapter saves

It uses the Git Data API rather than the simpler file API: create a tree with the changed files, create a
commit on top of the commit it read, then move the branch without force. A change that touches several files
(moving a task to another week, a wrap-up) is one commit. If the branch has moved, the update is rejected and
the transaction runs again. The adapter computes Git's file ids locally, so reading back what it just wrote
costs a single request.

## Data layout

```
circadian.json                 format version
config/projects.json           Claude Projects
config/calendars.json          private calendar links
weeks/2026-W50.json            one file per ISO week: its tasks, by day or Unsorted
recurring.json                 repeat rules
inbox.json                     items Claude filed, waiting for a yes
entries.json                   notes, decisions, references
links.json                     conversations and artifacts in Claude, per Claude Project
captures/2026-12.json          voice notes word for word, one file per month
calendar/events.json           written hourly by the calendar job
AGENTS.md                      the contract Claude follows
```

Recurring tasks are created in a week the first time that week is opened. Each occurrence gets a
deterministic id and is recorded in the week's `generated` list, so two devices cannot create it twice and
moving or dropping one never brings it back.

## Moving to real hosting and a database

Nothing in `src/domain` or `src/ui` changes. The work is in three places.

1. **Storage.** Write a class that implements `DocumentStore` against your API. The smallest version is one
   table, `documents(owner_id, path, content, revision)`, with `transact` as a database transaction that
   checks the revision. That is a few dozen lines and the app runs on it unchanged. Later, split documents
   into real tables (`tasks`, `recurring`, `entries`) behind the same interface, or move `apply` to the
   server and have the client post commands. `src/data/localStore.ts` is the reference implementation of the
   contract, and `src/app/engine.test.ts` runs against it.
2. **Sign-in.** `src/app/session.ts` holds who is signed in. Replace the pasted token with an OAuth or
   session-cookie flow and have `storeFor` return the new store.
3. **Calendar sync.** `data-template/.circadian/calendar-sync.mjs` is a plain Node script. Run it from a
   server cron instead of GitHub Actions and write its output through the API.

To migrate a person's data, read their repository files once and insert them. The file formats are the
import format.

## Testing

`npm test` covers the domain (dates across a decade of ISO weeks, recurrence edge cases, every command
including wrap-up), the GitHub adapter against an in-memory stand-in for the API (first commit, multi-file
commits, conflict retry), and the engine (optimistic updates, offline queue across a reload, dropped
changes, picking up outside changes).
