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
