/**
 * The composer's stories: a session whose agent offers what a real harness does (a mode, a model
 * among seventy, an effort, two toggles, an agent), and commands with argument hints, so the row,
 * the agent's options menu and the popups can be seen; the same with full access chosen
 * (`composer-risky`, named in the row), with a model of a long name (`composer-long-model`), and
 * on an agent that reports few options (`composer-few`); the model picker on an agent signed out,
 * signing in, failed, or not installed. `composer-chips` starts with a draft of every chip kind.
 */
import type {
  AgentsView,
  CommandView,
  HarnessView,
  OptionView,
  PageSeen,
} from '@localix-code/contracts'
import { harnessId } from '@localix-code/contracts'
import type { Draft } from '@localix-code/ui'

import { CWD, listState, must, session, user } from './fixtures.ts'
import { GROUPS } from './models.ts'
import { OPTIONS, optionsFor } from './real-options.ts'
import type { Story } from './story-types.ts'

const COMMANDS: readonly CommandView[] = [
  { name: 'review', description: 'Review the current changes', hint: '[branch]', skill: false },
  {
    name: 'compact',
    description: 'Compact the conversation',
    hint: '[instructions]',
    skill: false,
  },
  { name: 'init', description: 'Write an AGENTS.md for this repository', hint: null, skill: false },
  {
    name: 'pr-comments',
    description: 'Answer the comments on a pull request',
    hint: '<number>',
    skill: false,
  },
  { name: 'frontend-design', description: 'Design guidance for UI work', hint: null, skill: true },
]

/** The page open beside the chat, as a page chip and a comment's chip name it. */
const SETTINGS_PAGE: PageSeen = {
  target: { kind: 'internal', id: 'page-1' },
  url: 'http://localhost:5173/settings',
  label: 'Profile · Settings',
  epoch: 'run-1',
}

const CHIPS: Draft = {
  text: 'Why does the queue drop items when the retry gives up?',
  parts: [
    { kind: 'ref', ref: { kind: 'file', path: `${CWD}/src/sync/queue.ts`, lines: null } },
    {
      kind: 'ref',
      ref: { kind: 'selection', path: `${CWD}/src/sync/retry.ts`, lines: { start: 12, end: 40 } },
    },
    {
      kind: 'ref',
      ref: {
        kind: 'symbol',
        path: `${CWD}/src/sync/queue.ts`,
        lines: { start: 5, end: 60 },
        name: 'SyncQueue',
        symbol: 'class',
      },
    },
    { kind: 'ref', ref: { kind: 'problems', path: null } },
    { kind: 'ref', ref: { kind: 'terminal', terminal: 'zsh' } },
    { kind: 'ref', ref: { kind: 'changes', folder: CWD, scope: 'working' } },
    { kind: 'ref', ref: { kind: 'folder', path: `${CWD}/docs` } },
    { kind: 'ref', ref: { ...SETTINGS_PAGE, kind: 'page' } },
    {
      kind: 'ref',
      ref: {
        kind: 'element',
        id: 'comment-1',
        page: SETTINGS_PAGE,
        note: 'Make it the primary button, and keep it in view while the form scrolls.',
        element: {
          role: 'button',
          name: 'Save Changes',
          selector: '#profile-save',
          text: 'Save Changes',
          html: '<button id="profile-save" type="submit">Save Changes</button>',
          box: { x: 40, y: 300, width: 120, height: 36 },
          viewport: { width: 900, height: 560 },
        },
        label: 'Save Changes',
      },
    },
  ],
}

/** `options` with the mode set to `mode`. */
const withMode = (options: readonly OptionView[], mode: string): readonly OptionView[] =>
  options.map((option) =>
    'choices' in option && option.category === 'mode' ? { ...option, value: mode } : option,
  )

/** OpenCode's first model: an agent that reports a mode and an agent, nothing more. */
const OPENCODE_MODEL = GROUPS.find((group) => group.id === 'opencode')?.values[0]?.value ?? ''

function composerStory(
  now: number,
  draft: Draft | null,
  options: readonly OptionView[] = OPTIONS,
): Story {
  const view = session(
    'c1',
    [user('u1', 'Make the sync retry back off exponentially.', now - 60_000)],
    {
      options,
      commands: COMMANDS,
    },
  )
  return {
    state: { ...listState(now), open: { [view.id]: view } },
    route: { kind: 'session', session: view.id },
    beats: [],
    drafts: draft ? { [view.id]: draft } : {},
  }
}

const LLX = must(harnessId('localix-cli'))

/** Localix CLI as localixd lists it before a sign-in: two ways (OpenRouter in the browser, a key). */
const LOCALIX_CLI: HarnessView = {
  id: LLX,
  name: 'Localix CLI',
  state: 'ready',
  icon: null,
  source: 'installed',
  removable: true,
  signIn: [
    {
      id: 'openrouter',
      name: 'OpenRouter',
      description: 'Sign in with your OpenRouter account in the browser',
      kind: 'agent',
    },
    {
      id: 'openrouter-key',
      name: 'OpenRouter API key',
      description: 'Paste a key from openrouter.ai/keys',
      kind: 'agent',
    },
  ],
}

/** The composer with Localix CLI on the rail, signed out; `agents` says where its sign-in is. */
function signInStory(now: number, agents: Partial<AgentsView>): Story {
  const base = composerStory(now, null)
  const { connection } = base.state
  return {
    ...base,
    state: {
      ...base.state,
      // In the list's own place: the base list holds Localix CLI without its ways in, and a
      // second one of the same id would hide these.
      connection: {
        ...connection,
        harnesses: connection.harnesses.map((one) => (one.id === LLX ? LOCALIX_CLI : one)),
      },
      agents: {
        ...base.state.agents,
        signedIn: { ...base.state.agents.signedIn, [LLX]: 'unauthenticated' },
        ...agents,
      },
    },
  }
}

/** The composer with Localix CLI on the rail and its program not on the computer: what the picker
 *  says of an agent not installed, with its own page to read how to install it. */
function notInstalledStory(now: number): Story {
  const base = signInStory(now, {})
  const { connection } = base.state
  const missing: HarnessView = {
    ...LOCALIX_CLI,
    state: 'missing',
    signIn: [],
    command: 'llx',
    url: 'https://cli.localix.ai',
  }
  return {
    ...base,
    state: {
      ...base.state,
      connection: {
        ...connection,
        harnesses: connection.harnesses.map((one) => (one.id === LLX ? missing : one)),
      },
    },
  }
}

export const COMPOSER_STORIES: Readonly<Record<string, (now: number) => Story>> = {
  composer: (now) => composerStory(now, null),
  'composer-risky': (now) => composerStory(now, null, withMode(OPTIONS, 'bypassPermissions')),
  'composer-long-model': (now) => composerStory(now, null, optionsFor('claude/sonnet[1m]', false)),
  'composer-few': (now) => composerStory(now, null, optionsFor(OPENCODE_MODEL, false)),
  'picker-signin': (now) => signInStory(now, {}),
  'picker-waiting': (now) =>
    signInStory(now, {
      busy: { [LLX]: 'signin' },
      waiting: {
        id: LLX,
        url: 'https://openrouter.ai/auth?callback_url=http://127.0.0.1:53121',
        message: '',
      },
    }),
  'picker-failed': (now) =>
    signInStory(now, {
      failed: { id: LLX, action: 'signin', message: 'The browser did not come back in time' },
    }),
  'picker-not-installed': (now) => notInstalledStory(now),
  'composer-chips': (now) => composerStory(now, CHIPS),
  'draft-loading': (now) => ({
    state: {
      ...listState(now),
      draft: { harness: null, options: [], commands: [], loading: true },
    },
    route: { kind: 'home' },
    beats: [],
  }),
}
