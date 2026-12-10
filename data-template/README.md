# Circadian data

This private repository holds your Circadian tasks, notes and voice notes. Nobody else can see it.

- The **Circadian app** reads and writes it with an access token that only works on this repository.
- **Claude** reads and writes it through its GitHub connector, following [AGENTS.md](AGENTS.md).
- A scheduled job copies your calendars into `calendar/events.json` once an hour, if you added calendar links.

You never need to edit these files by hand. Every change is a commit, so the history is a full log of what
happened and anything can be undone.

## Leaving a voice note

Open Claude, tap the microphone on your keyboard and start with the word "Circadian":

> Circadian, Thursday chase the SOW. And remind me to book the car in.

For this to work in any chat, add this line to your instructions for Claude:

> When a message starts with "Circadian", open my `REPO` repository on GitHub, read `AGENTS.md` and follow it.
