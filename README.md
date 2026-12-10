# Circadian

A to-do list and second brain that runs on your day. You talk to Claude, Claude files what you said, and this
app is where you see and plan it: a week of days, each in its own colour.

- **One app, many people, nothing shared.** The app is a static site. Each person's tasks and notes live in
  their own private GitHub repository. There is no Circadian server and no Circadian database.
- **Claude is the intelligence.** Claude reads and writes the same repository through its GitHub connector,
  following `AGENTS.md` in that repository. The app itself contains no AI model.
- **A backlog for every agent.** The data is plain files, so any agent that can open the repository can take
  work from it and report back as a signed comment on the task. `AGENTS.md` sets the rules they all follow.
- **Free to run.** GitHub Pages for the app, a private repository for data, GitHub Actions for calendar sync.

## What it does

- Week board with a section per day, an **Unsorted** list on top, drag and drop between them, and comments.
- **Week wrap-up**: move everything still open to next week in one go. Recurring tasks skip the move and
  arrive on their own days.
- **Recurring tasks**: every N days, weeks, months or years, with an end date or count.
- **Captures**: every voice note, word for word. What still needs a yes sits on top with Claude's best
  guess; the rest is sorted and opens to show where each part went.
- **Hand-off**: assign a task to one of your agents. It takes its own tasks and reports back on them.
- **Claude Projects**: pages named to match your projects in Claude, which Claude reads as context, with
  links back to the project's conversations and artifacts.
- **Calendars**: Outlook and Google events inside each day, one way, from private ICS links.
- Works offline, installs to a phone's Home Screen, light by day and dark at dusk.

## Using it

1. Open the app and follow the six setup steps. You create an empty private repository and an access token
   that can reach only that repository. The app writes the starting files.
2. Connect GitHub in Claude and add the one-line instruction the app gives you.
3. Start a message to Claude with "Circadian" and say what is on your mind.

To look around first, choose **Try it with sample data** on the first screen. Nothing leaves the browser.

## Development

```sh
npm install
npm run dev        # http://localhost:5173
npm run check      # lint, type-check, tests and a production build
```

Requires Node 22 or later. The project is TypeScript, React and Vite, with Vitest for tests.

| Path | What lives there |
| --- | --- |
| `src/domain` | Pure logic: dates and ISO weeks, recurrence, commands, file schemas. No browser, no network. |
| `src/data` | The storage port and its adapters: GitHub, and browser-only for sample data and tests. |
| `src/app` | The sync engine, session, routing, theme. |
| `src/ui` | Screens and components. |
| `data-template` | Files written into a new data repository: Claude's instructions and the calendar sync job. |
| `docs/ARCHITECTURE.md` | How it fits together, and how to move it to real hosting and a database. |

## Deploying

The build is a folder of static files with relative paths, so it runs from any static host.

On GitHub Pages: make the repository public, set **Settings, Pages, Source** to **GitHub Actions**, and push
to `main`. `.github/workflows/deploy.yml` does the rest. GitHub's free plan serves Pages from public
repositories only; this repository holds code and no one's data.

## Security

- The access token is kept in the browser's local storage and sent only to `api.github.com`. The built app
  ships a Content Security Policy that blocks any other destination and any script not from the app itself.
- Use a fine-grained token limited to the one data repository. The app refuses to connect to a public one.
- Calendar links are secrets. They are stored only in the person's private repository.

## Not built yet

- Swipe gestures on phone rows (use the row menu or press and hold to drag).
- Sign in with GitHub. That needs a small server; today you paste a token.
- Editing a task's notes beyond its title and comments.
