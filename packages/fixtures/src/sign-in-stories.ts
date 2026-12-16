/**
 * An agent's sign-in program at each place it can be, in the agents panel: the screens are what
 * such programs print (an address that comes back to the machine's loopback, a device code, a
 * menu), wrapped over the terminal's width as the daemon tells them, and the ends are the three
 * the agent's answer makes (asked, cannot say, still signed out).
 */
import type { SignInRunState, SignInTerminal, TerminalRow } from '@localix-code/contracts'
import { harnessId, SIGN_IN_COLS } from '@localix-code/contracts'

import { agentsStory } from './agents-base.ts'
import { must } from './fixtures.ts'
import type { Story } from './story-types.ts'

const COPILOT = must(harnessId('copilot'))

const HARNESS = {
  id: COPILOT,
  name: 'GitHub Copilot',
  state: 'ready',
  icon: null,
  source: 'installed',
  removable: true,
  signIn: [{ id: 'login', name: 'Sign in', description: null, kind: 'terminal' }],
} as const

const row = (text: string): TerminalRow =>
  text === '' ? [] : [{ x: 0, text, look: null, wide: false }]

/** The program's terminal showing `lines`, each wrapped over the terminal's width. */
function program(lines: readonly string[], state: SignInRunState): SignInTerminal {
  const rows = lines.flatMap((line) => {
    const parts = line.match(new RegExp(`.{1,${SIGN_IN_COLS}}`, 'gu')) ?? ['']
    return parts.map((text, at) => ({ text, wrapped: at < parts.length - 1 }))
  })
  return {
    id: COPILOT,
    method: 'login',
    state,
    screen: {
      cols: SIGN_IN_COLS,
      rows: rows.length,
      lines: rows.map((each) => row(each.text)),
      wrapped: rows.map((each) => each.wrapped),
      cursor: null,
      colors: null,
      alternate: false,
      found: null,
    },
  }
}

const RUNNING: SignInRunState = { at: 'running', terminal: 't-1' }
const ended = (agent: 'asked' | 'said' | 'silent'): SignInRunState => ({
  at: 'ended',
  terminal: 't-1',
  end: { code: 0, signal: null },
  agent,
})

const LOOPBACK = [
  'Opening your browser to authenticate...',
  "If it doesn't open automatically, visit:",
  'https://github.com/login/oauth/authorize?client_id=Ov23ctDVkRmgkPke0Mmm&redirect_uri=http%3A%2F%2F127.0.0.1%3A61062%2Fcallback&scope=read%3Auser+read%3Aorg+repo+gist&state=r1fSLfZ2Wl7B0SSllVfgVOxyswce4Z2pmxoket7dGnY&code_challenge=nK_-beW184Azpsj1QRscrGUKdluRVue5q4_NTiYOvbI&code_challenge_method=S256',
  'Waiting for authorization...',
]

const DEVICE = [
  'To authenticate, visit https://github.com/login/device and enter the code below.',
  'First copy your one-time code: 1A2B-3C4D',
  'Waiting for authorization...',
]

const MENU = [
  '? What account do you want to log into?',
  '> GitHub.com',
  '  GitHub Enterprise Server',
]

const DONE = ['Signed in as octocat.']

/** The agents panel with the program of GitHub Copilot's sign-in at `terminal`. */
function signingIn(now: number, terminal: SignInTerminal): Story {
  const story = agentsStory(now, { terminal, busy: { [COPILOT]: 'signin' } })
  const connection = story.state.connection
  return {
    ...story,
    state: {
      ...story.state,
      connection: { ...connection, harnesses: [...connection.harnesses, HARNESS] },
    },
  }
}

export const SIGN_IN_STORIES: Readonly<Record<string, (now: number) => Story>> = {
  'agents-signin-page': (now) => signingIn(now, program(LOOPBACK, RUNNING)),
  'agents-signin-code': (now) => signingIn(now, program(DEVICE, RUNNING)),
  'agents-signin-menu': (now) => signingIn(now, program(MENU, RUNNING)),
  'agents-signin-checking': (now) => signingIn(now, program(DONE, ended('asked'))),
  'agents-signin-silent': (now) => signingIn(now, program(DONE, ended('silent'))),
  'agents-signin-out': (now) => signingIn(now, program(DONE, ended('said'))),
}
