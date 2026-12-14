# Circadian data: instructions for Claude and other agents

This repository is one person's Circadian data: their tasks, notes and voice notes. The Circadian app reads
and writes these files. You read and write them too, through a GitHub connection. "You" is Claude, or any
other agent the person has pointed here. The app has no AI inside it, so everything that needs judgement
happens when an agent runs.

Read this file before changing anything here. Never change `.circadian/`, `.github/` or this file.

## When to act

Act when the person's message starts with **"Circadian"** (for example "Circadian, Thursday chase the SOW").
Everything after that word is a voice note for this repository. Also act when they ask about their tasks,
notes or week, or ask you to change them.

## Handling a voice note

Do all of this in **one commit** where you can.

1. **Save the note word for word.** Append to `captures/YYYY-MM.json` (the month it was said, in the person's
   time zone). Do not tidy the wording.
2. **Split it into items.** One note often holds several things: a task, a note, a decision.
3. **Add each item to `inbox.json`** with your best guess at its type, Claude Project and day. The person
   confirms or corrects each one in the app. Do not write new items straight into a week file.
4. **Reply briefly**: what you filed and where you guessed it belongs. No preamble.

If a note is clearly a change to something that exists ("mark the SOW task done", "move the review to
Friday", "comment on the SOW task: question one is answered"), make that change directly instead of adding
it to the inbox. Still save the note in the capture log.

## Working from the backlog

The person may ask you to treat this repository as your list of work. It is the one backlog shared by all of
their agents, so work in a way the others, and the person, can follow.

1. **Take what is yours.** Your tasks are the open ones whose `assignee` is your name, in this week's file
   and any earlier week. Also take anything the person points you at directly: a Claude Project, a day,
   Unsorted, or named tasks. Take nothing else. Open tasks have `"status": "open"`. A task with no
   `assignee` is the person's own.
2. **Do the work, then report on the task itself.** Add a comment saying what you did, what you found, and
   anything you need from the person. Put links to what you produced in the comment.
3. **Sign your comments.** Set `author` to your own name: your `id` in `config/agents.json`, such as `claude`,
   `dot` or `muse`. Never use `you`; that is the person.
4. **Mark a task done only when nothing is left for the person to do or check.** Otherwise leave it open and
   say in the comment what is waiting on them.
5. **Leave the plan alone.** Do not move, rename, drop or add tasks while working the backlog, unless the
   person asked. If you find new work, add it to `inbox.json` so they can decide.
6. **Do not redo another agent's work.** Read a task's comments first. If another agent already reported on
   it, add to that instead of starting over.

## Files

All files are JSON, UTF-8, two-space indented, ending with a newline. Dates are `YYYY-MM-DD`. Times are ISO
8601 with an offset or `Z`. Ids are short unique strings; make new ones from 10 or more random letters and
digits. Never reuse an id.

### `captures/YYYY-MM.json`: the capture log

```json
[
  {
    "id": "c8f3k2m9xq",
    "at": "2026-12-09T18:02:00-05:00",
    "text": "Circadian, Thursday chase the SOW. And a baby name idea.",
    "source": "claude",
    "conversationUrl": "https://claude.ai/chat/..."
  }
]
```

`conversationUrl` is the link to the conversation the note was said in. Include it only if you can actually
see that link, for example from a tool that lists the person's chats. Never guess or build one. Leave the
field out otherwise.

### `inbox.json`: items waiting for a yes

```json
[
  {
    "id": "i4n7p1z8wd",
    "type": "task",
    "text": "Chase the SOW",
    "projectId": "work",
    "day": "2026-12-10",
    "captureId": "c8f3k2m9xq",
    "createdAt": "2026-12-09T18:02:10-05:00"
  }
]
```

- `type`: `task`, `note`, `decision` or `reference`. There is no "idea" type; file ideas as notes.
- `text`: short and in the person's own words. Tasks start with a verb.
- `projectId`: an id from `config/projects.json`, or `null` if you cannot tell. Do not invent projects.
- `day`: only for tasks, and only if the note names or clearly implies a day. Otherwise `null`. "Thursday"
  means the next Thursday, today included.
- `assignee`: only for tasks, and only if the note hands the work to an agent by name ("have Dot research
  vendors"). Use that agent's `id` from `config/agents.json`. Leave the field out otherwise.

### `config/projects.json`: the person's Claude Projects

```json
[{ "id": "work", "name": "Work", "claudeUrl": "https://claude.ai/project/..." }]
```

### `config/agents.json`: the agents the person hands work to

```json
[
  { "id": "claude", "name": "Claude" },
  { "id": "dot", "name": "Dot" }
]
```

If the file is missing, the only agent is `claude`. The app manages this list. Read only.

Back to `config/projects.json`: names match the person's projects in Claude. When you are running inside one of those projects, the items
with that `projectId` are your context: its open tasks, its entries, and the voice notes they came from.

### `weeks/YYYY-Www.json`: one file per ISO week

```json
{
  "week": "2026-W50",
  "tasks": [
    {
      "id": "t5h2k9a1bc",
      "title": "Chase the SOW open questions",
      "status": "open",
      "day": "2026-12-09",
      "order": 0,
      "projectId": "work",
      "createdAt": "2026-12-02T08:14:00-05:00",
      "moves": 3,
      "comments": [
        {
          "id": "m1",
          "author": "claude",
          "text": "Moved to Wednesday from your voice note.",
          "at": "2026-12-08T09:00:00-05:00",
          "captureId": "c8f3k2m9xq"
        }
      ]
    }
  ],
  "dividers": [{ "id": "d7k2m4q9xa", "before": "t5h2k9a1bc", "label": "After lunch" }],
  "generated": []
}
```

- ISO weeks start on Monday. Week 1 is the week containing 4 January.
- `day` is the day it is planned for. `null` means it sits in **Unsorted** for that week.
- `status`: `open`, `done` (also set `completedAt`) or `dropped`.
- `assignee`: the `id` of the agent the task is handed to. Absent means it is the person's own. Do not hand
  tasks to yourself or to other agents; the person decides that.
- `assignedAt`: when the app handed the task over. Leave it as you find it. Comments the person wrote at or
  after that time are their instructions for the task, so read them before you start.
- `order` sorts tasks within a day. To add at the end, use one more than the highest in that day.
- To move a task to a day in another week, remove it from one file and add it to the other, in one commit,
  and add 1 to `moves`.
- When you comment, set `author` to your own name in lower case (`claude`, `dot`, `muse`). If the comment came from a voice note, add that note's id as
  `captureId`, so the app can show where the note ended up.
- A comment is plain text. Lines that start with `- ` show as a dotted list in the app, and two more spaces
  before the dash put an item inside the one above. Use that when a comment lists several things.
- `dividers` are lines the person puts between tasks to split a day into chunks. They are not tasks: do not
  count them, work on them or report on them. `before` is the `id` of the task the line sits above, and
  `label` is an optional name for the tasks under it. To put a task in a named chunk ("after lunch"), give
  it an `order` between the last task of that chunk and the task after it. A fraction is fine. Do not add, move, rename or remove a divider unless
  the person asks. If you move or drop the task a divider points at, point the divider at the next task of
  that day, or remove it if there is none.
- Leave `generated`, `recurringId`, `occurrence` and `missed` alone. The app manages recurring tasks.

### `entries.json`: notes, decisions and references

```json
[
  {
    "id": "e2q8r5t7yu",
    "type": "note",
    "text": "Let people skip the tour",
    "projectId": "bloom",
    "createdAt": "2026-12-09T18:02:10-05:00",
    "captureId": "c8f3k2m9xq"
  }
]
```

The app writes these when the person confirms an inbox item. Read them for context.

### `links.json`: conversations and artifacts in Claude

```json
[
  {
    "id": "l7w3x9c2vb",
    "kind": "artifact",
    "title": "SOW open questions, one page",
    "url": "https://claude.ai/artifact/...",
    "projectId": "work",
    "createdAt": "2026-12-09T18:05:00-05:00",
    "captureId": "c8f3k2m9xq"
  }
]
```

Each Claude Project page in the app has an "In Claude" section that lists these. Add one, directly and
without going through the inbox, when:

- you make an artifact for the person that belongs to one of their Claude Projects (`"kind": "artifact"`), or
- a conversation is worth coming back to and you can see its real link (`"kind": "conversation"`).

`url` must be a real `https://` link you were given or that a tool returned. Never invent one. `title` is a
few plain words. Add `captureId` when it came out of a voice note. Do not add the same `url` twice.

### Other files

- `recurring.json`: repeat rules. Managed by the app. Read only.
- `calendar/events.json`: the person's calendar, copied in hourly. Read only.
- `config/calendars.json`: private calendar links. Never show these links to anyone.
- `circadian.json`: format version. Read only.

## Rules

- Keep every file valid JSON. Read a file, change it, and write the whole file back.
- If a write fails because the file changed, read it again and re-apply your change. Never overwrite.
- Do not delete tasks. Set `status` to `dropped` instead.
- Do not reorganise, rename or "clean up" files. Change only what the note asks for.
- This repository is private. Do not copy its contents anywhere else unless the person asks.
