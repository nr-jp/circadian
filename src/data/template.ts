/** The files Circadian writes into a new data repository. The originals live in /data-template. */
import agents from '../../data-template/AGENTS.md?raw';
import readme from '../../data-template/README.md?raw';
import syncScript from '../../data-template/.circadian/calendar-sync.mjs?raw';
import syncWorkflow from '../../data-template/.github/workflows/calendar-sync.yml?raw';

export const WORKFLOW_PATH = '.github/workflows/calendar-sync.yml';

export function starterFiles(repository: string): Record<string, string> {
  return { 'AGENTS.md': agents, 'README.md': readme.replaceAll('REPO', repository) };
}

/** Installing these needs a token that is allowed to write workflows. */
export const calendarSyncFiles: Record<string, string> = {
  '.circadian/calendar-sync.mjs': syncScript,
  [WORKFLOW_PATH]: syncWorkflow,
};

/** The one line a person adds to Claude so that voice notes find their way here. */
export function claudeInstruction(repository: string): string {
  return `When a message starts with "Circadian", open my ${repository} repository on GitHub, read AGENTS.md and follow it.`;
}

/** What a person tells an agent so it treats Circadian as its list of work. */
export function agentInstruction(repository: string, agent: { id: string; name: string }): string {
  return `My backlog lives in my ${repository} repository on GitHub. Read AGENTS.md there first and follow it. Your name there is "${agent.id}". Work on the open tasks assigned to you, and on anything else I point you to. Comment on each task with what you did, signed with your name.`;
}

export const VOICE_EXAMPLES = [
  {
    say: 'Circadian, tomorrow chase the SOW open questions. Friday book the car in for a service.',
    does: 'Two tasks land in Captures with a day each, waiting for a yes.',
  },
  {
    say: 'Circadian, note for Work: the client wants weekly check-ins.',
    does: 'A note, filed under the Work project.',
  },
  {
    say: 'Circadian, comment on the SOW task: question one is answered.',
    does: 'A comment appears on that task straight away.',
  },
  {
    say: 'Circadian, move the car service to Monday and mark the SOW task done.',
    does: 'Both change straight away, with nothing to confirm.',
  },
  {
    say: 'Circadian, what is on my plate tomorrow?',
    does: 'Claude reads your week and answers in the chat.',
  },
] as const;

export const AGENT_EXAMPLES = [
  {
    say: 'Every weekday at 8, open my backlog and work through the open tasks assigned to you. Comment on each with what you did and what you need from me.',
    does: 'A standing morning run on its own queue.',
  },
  {
    say: 'Look at Unsorted in this week\u2019s backlog. Do anything that is research and leave your findings as a comment.',
    does: 'Clears the pile nobody has planned yet.',
  },
  {
    say: 'On Friday afternoon, comment on every task still open this week with a suggested next step.',
    does: 'Makes the week wrap-up quicker.',
  },
] as const;

/** Something to say to Claude that hands work to an agent. */
export const HANDOFF_EXAMPLE = 'Circadian, have Dot research three vendors for the offsite by Friday.';
