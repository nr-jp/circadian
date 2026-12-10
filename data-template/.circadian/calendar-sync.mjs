// Copies events from your private calendar links into calendar/events.json.
// Runs inside GitHub Actions on a schedule. Circadian only ever reads the result.
//
// Links live in config/calendars.json, which the Circadian app writes for you:
//   [{ "id": "work", "name": "Work", "url": "https://.../calendar.ics" }]
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import ical from 'node-ical';

const DAY = 86_400_000;
const from = new Date(Date.now() - 14 * DAY);
const to = new Date(Date.now() + 90 * DAY);
const OUTPUT = 'calendar/events.json';

const readJson = async (path, fallback) => {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch {
    return fallback;
  }
};

const dateOnly = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

async function eventsFrom(calendar) {
  const url = calendar.url.replace(/^webcal:/i, 'https:');
  const response = await fetch(url, { headers: { 'User-Agent': 'circadian-calendar-sync' } });
  if (!response.ok) throw new Error(`answered ${response.status}`);
  const parsed = ical.sync.parseICS(await response.text());
  const events = [];
  for (const item of Object.values(parsed)) {
    if (item.type !== 'VEVENT' || item.status === 'CANCELLED') continue;
    for (const instance of ical.expandRecurringEvent(item, { from, to, expandOngoing: true })) {
      const allDay = Boolean(instance.isFullDay);
      const start = allDay ? dateOnly(instance.start) : instance.start.toISOString();
      const end = instance.end ? (allDay ? dateOnly(instance.end) : instance.end.toISOString()) : '';
      events.push({
        id: `${calendar.id}:${item.uid}:${start}`,
        title: String(instance.summary ?? item.summary ?? 'Busy'),
        start,
        end,
        allDay,
        calendar: calendar.name,
      });
    }
  }
  return events;
}

const calendars = await readJson('config/calendars.json', []);
const previous = await readJson(OUTPUT, { syncedAt: null, events: [] });
const events = [];
let failed = false;

for (const calendar of calendars) {
  try {
    events.push(...(await eventsFrom(calendar)));
  } catch (error) {
    // Keep what we had for this calendar rather than wiping it because of one bad fetch.
    failed = true;
    console.error(`Could not read "${calendar.name}": ${error.message}`);
    events.push(...previous.events.filter((event) => event.calendar === calendar.name));
  }
}

events.sort((a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id));

if (JSON.stringify(events) === JSON.stringify(previous.events)) {
  console.log(`No changes. ${events.length} events.`);
} else {
  await mkdir('calendar', { recursive: true });
  await writeFile(OUTPUT, `${JSON.stringify({ syncedAt: new Date().toISOString(), events }, null, 2)}\n`);
  console.log(`Wrote ${events.length} events from ${calendars.length} calendars.`);
}

if (failed) process.exitCode = 1;
