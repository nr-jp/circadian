/**
 * The GitHub access token: the link that fills in GitHub's form, and the task that reminds the person to renew
 * the token before it runs out.
 *
 * GitHub does tell API callers when a token expires, but in a response header that browsers are not allowed to
 * read from another site. So the person tells Circadian the date once, and the reminder is worked out from it.
 */
import type { Command } from '../domain/commands';
import { addDays, formatDate, weekIdOf, type ISODate } from '../domain/dates';

export const TOKEN_NAME = 'circadian';
/** How long a new token lasts when made from the setup link. GitHub allows up to 366 days. */
export const TOKEN_DAYS = 365;
/** How many days before the expiry the reminder task lands in the week. */
export const REMIND_DAYS = 5;

/** Where a person manages the tokens they already have. */
export const TOKENS_URL = 'https://github.com/settings/personal-access-tokens';

/**
 * GitHub's "new fine-grained token" form with the name, lifetime and permissions filled in. GitHub has no
 * parameter for choosing the repository, so that one choice is still made by hand.
 */
export function newTokenUrl(): string {
  const params = new URLSearchParams({
    name: TOKEN_NAME,
    description: 'Lets the Circadian app read and write my circadian-data repository.',
    expires_in: String(TOKEN_DAYS),
    contents: 'write',
    workflows: 'write',
  });
  return `${TOKENS_URL}/new?${params.toString()}`;
}

export const defaultExpiry = (today: ISODate): ISODate => addDays(today, TOKEN_DAYS);

/** The id of the reminder for a token expiring on a given date. The same on every device, so it is added once. */
export const reminderId = (expires: ISODate): string => `token-${expires}`;

/** The day the reminder sits on: a few days before the expiry, or today when that has already passed. */
export function reminderDay(expires: ISODate, today: ISODate): ISODate {
  const day = addDays(expires, -REMIND_DAYS);
  return day < today ? today : day;
}

/** Adds the reminder task, with a note on how to renew. Safe to run on every device and more than once. */
export function reminderCommands(expires: ISODate, today: ISODate, at: string): Command[] {
  const day = reminderDay(expires, today);
  const week = weekIdOf(day);
  const id = reminderId(expires);
  return [
    {
      type: 'task.add',
      week,
      id,
      title: `Renew the Circadian access token. It expires on ${formatDate(expires)}.`,
      day,
      projectId: null,
      at,
    },
    {
      type: 'task.comment',
      week,
      id,
      comment: {
        id: `${id}-how`,
        author: 'circadian',
        text:
          'On GitHub, open Settings, Developer settings, Personal access tokens, Fine-grained tokens. ' +
          'Open the token called circadian and click Regenerate token. Copy the new token, then paste it ' +
          'in Circadian under Settings, Access token, with its new expiry date. Do that on each device you use.',
        at,
      },
    },
  ];
}

/** Ticks off the reminder for a token that has been replaced. Does nothing if the task was moved or is gone. */
export function retireCommand(expires: ISODate, at: string): Command {
  return {
    type: 'task.status',
    week: weekIdOf(addDays(expires, -REMIND_DAYS)),
    id: reminderId(expires),
    status: 'done',
    at,
  };
}
