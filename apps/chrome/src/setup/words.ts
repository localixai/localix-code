/**
 * What the panel says while localixd does not answer, in plain words for a person who may never
 * have opened a terminal: per problem a title, one sentence and what mends it. On a Mac that is
 * the app, downloaded and opened once: it puts the latest localixd in place and lets the browsers
 * here start it, so nothing is typed; the command stays one step away for those who prefer it.
 * On Linux, and when only the browsers' permission is missing, the command is the way. Windows
 * has no localixd release yet, so there the panel says it is coming and offers nothing to run.
 * Installing and updating are the same: the app or the installer brings the latest localixd.
 */
import type { Problem } from '../native/port.ts'

/** The installer: the latest localixd, and every Chromium browser here may start it. */
export const INSTALL = 'curl -fsSL https://dl.localix.ai/install.sh | sh'

/** The Mac app, the latest release's disk image: opened once, it installs localixd for Chrome. */
export const APP =
  'https://github.com/localixai/localix-code/releases/latest/download/Localix-Code-macos.dmg'

/** The same with npm, for a person who keeps their tools there. */
export const NPM = 'npm i -g localixd && localixd browsers'

/**
 * What mends it: the app's download (the command one step away), the command, or nothing yet
 * (a system localixd has no release for).
 */
type SetupWay = 'app' | 'command' | 'soon'

export interface SetupWords {
  readonly title: string
  readonly lead: string
  readonly command: string
  readonly way: SetupWay
}

const WORDS: Readonly<Record<Problem, SetupWords>> = {
  missing: {
    title: 'One step to start',
    lead: 'Localix Code runs your coding agents on this computer. Install it once and this panel connects by itself.',
    command: INSTALL,
    way: 'app',
  },
  forbidden: {
    title: 'Let Chrome start Localix Code',
    lead: 'Localix Code is installed, but this browser may not start it yet. Run this once.',
    command: 'localixd browsers',
    way: 'command',
  },
  ended: {
    title: 'Update Localix Code',
    lead: 'The Localix Code on this computer could not start for the browser. Installing it again updates it.',
    command: INSTALL,
    way: 'app',
  },
}

/** Windows, whatever the problem: localixd has no release for it yet. */
const SOON: SetupWords = {
  title: 'Windows is coming soon',
  lead: 'Localix Code runs on macOS and Linux for now. Windows support is on its way.',
  command: '',
  way: 'soon',
}

/** The words for a problem on a system: only a Mac has the app to download, Windows nothing yet. */
export function setupWords(problem: Problem, platform: string): SetupWords {
  if (platform === 'Windows') return SOON
  const words = WORDS[problem]
  return platform === 'macOS' || words.way !== 'app' ? words : { ...words, way: 'command' }
}

/** How to open a terminal and run a command, for the system Chrome says it runs on. */
export function terminalHow(platform: string): string {
  return platform === 'macOS'
    ? 'Open Terminal (press ⌘ Space, type Terminal, press Return), paste this and press Return.'
    : 'Open a terminal, paste this and press Return.'
}
