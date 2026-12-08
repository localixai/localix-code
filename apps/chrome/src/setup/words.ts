/**
 * What the panel says while localixd does not answer, in plain words for a person who may never
 * have opened a terminal: per problem a title, one sentence and the one command that mends it,
 * and how to open a terminal on their system. Installing and updating are the same command: the
 * installer puts the latest localixd in place and lets the browsers here start it.
 */
import type { Problem } from '../native/port.ts'

/** The installer: the latest localixd, and every Chromium browser here may start it. */
export const INSTALL = 'curl -fsSL https://dl.localix.ai/install.sh | sh'

/** The same with npm, for a person who keeps their tools there. */
export const NPM = 'npm i -g localixd && localixd browsers'

export interface SetupWords {
  readonly title: string
  readonly lead: string
  readonly command: string
}

const WORDS: Readonly<Record<Problem, SetupWords>> = {
  missing: {
    title: 'One step to start',
    lead: 'Localix Code runs your coding agents on this computer. Install it once and this panel connects by itself.',
    command: INSTALL,
  },
  forbidden: {
    title: 'Let Chrome start Localix Code',
    lead: 'Localix Code is installed, but this browser may not start it yet. Run this once.',
    command: 'localixd browsers',
  },
  ended: {
    title: 'Update Localix Code',
    lead: 'The Localix Code on this computer could not start for the browser. Installing it again updates it.',
    command: INSTALL,
  },
}

export function setupWords(problem: Problem): SetupWords {
  return WORDS[problem]
}

/** How to open a terminal and run a command, for the system Chrome says it runs on. */
export function terminalHow(platform: string): string {
  return platform === 'macOS'
    ? 'Open Terminal (press ⌘ Space, type Terminal, press Return), paste this and press Return.'
    : 'Open a terminal, paste this and press Return.'
}
