# Circadian data: instructions for Claude

This repository is one person's Circadian data: their tasks, notes and voice notes. The Circadian app reads
and writes these files. You (Claude) read and write them too, through the GitHub connector. The app has no AI
inside it, so everything that needs judgement happens when you run.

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

## Files

All files are JSON, UTF-8, two-space indented, ending with a newline. Dates are `YYYY-MM-DD`. Times are ISO
8601 with an offset or `Z`. Ids are short unique strings; make new ones from 10 or more random letters and
digits. Never reuse an id.

### `captures/YYYY-MM.json`: the capture log

```json
[{ "id": "c8f3k2m9xq", "at": "2026-12-09T18:02:00-05:00", "text": "Circadian, Thursday chase the SOW. And a baby name idea.", "source": "claude", "conversationUrl": "https://claude.ai/chat/..." }]
```

`conversationUrl` is the link to the conversation the note was said in. Include it only if you can actually
see that link, for example from a tool that lists the person's chats. Never guess or build one. Leave the
field out otherwise.

### `inbox.json`: items waiting for a yes

```json
[
  { "id": "i4n7p1z8wd", "type": "task", "text": "Chase the SOW", "projectId": "work", "day": "2026-12-10", "captureId": "c8f3k2m9xq", "createdAt": "2026-12-09T18:02:10-05:00" }
]
```

- `type`: `task`, `note`, `decision` or `reference`. There is no "idea" type; file ideas as notes.
- `text`: short and in the person's own words. Tasks start with a verb.
- `projectId`: an id from `config/projects.json`, or `null` if you cannot tell. Do not invent projects.
- `day`: only for tasks, and only if the note names or clearly implies a day. Otherwise `null`. "Thursday"
  means the next Thursday, today included.

### `config/projects.json`: the person's Claude Projects

```json
[{ "id": "work", "name": "Work", "claudeUrl": "https://claude.ai/project/..." }]
```

Names match the person's projects in Claude. When you are running inside one of those projects, the items
with that `projectId` are your context: its open tasks, its entries, and the voice notes they came from.

### `weeks/YYYY-Www.json`: one file per ISO week

```json
{
  "week": "2026-W50",
  "tasks": [
    {
      "id": "t5h2k9a1bc", "title": "Chase the SOW open questions", "status": "open", "day": "2026-12-09",
      "order": 0, "projectId": "work", "createdAt": "2026-12-02T08:14:00-05:00", "moves": 3,
      "comments": [{ "id": "m1", "author": "claude", "text": "Moved to Wednesday from your voice note.", "at": "2026-12-08T09:00:00-05:00", "captureId": "c8f3k2m9xq" }]
    }
  ],
  "generated": []
}
```

- ISO weeks start on Monday. Week 1 is the week containing 4 January.
- `day` is the day it is planned for. `null` means it sits in **Unsorted** for that week.
- `status`: `open`, `done` (also set `completedAt`) or `dropped`.
- `order` sorts tasks within a day. To add at the end, use one more than the highest in that day.
- To move a task to a day in another week, remove it from one file and add it to the other, in one commit,
  and add 1 to `moves`.
- When you comment, use `"author": "claude"`. If the comment came from a voice note, add that note's id as
  `captureId`, so the app can show where the note ended up.
- Leave `generated`, `recurringId`, `occurrence` and `missed` alone. The app manages recurring tasks.

### `entries.json`: notes, decisions and references

```json
[{ "id": "e2q8r5t7yu", "type": "note", "text": "Let people skip the tour", "projectId": "bloom", "createdAt": "2026-12-09T18:02:10-05:00", "captureId": "c8f3k2m9xq" }]
```

The app writes these when the person confirms an inbox item. Read them for context.

### `links.json`: conversations and artifacts in Claude

```json
[{ "id": "l7w3x9c2vb", "kind": "artifact", "title": "SOW open questions, one page", "url": "https://claude.ai/artifact/...", "projectId": "work", "createdAt": "2026-12-09T18:05:00-05:00", "captureId": "c8f3k2m9xq" }]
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
