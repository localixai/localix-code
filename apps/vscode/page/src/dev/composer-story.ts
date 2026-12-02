/**
 * The composer's stories: a session whose agent offers what a real harness does (a mode, a model
 * with a long name among seventy, an effort, two toggles that are on, an agent), and commands
 * with argument hints, so the toolbar's folding, the Options menu and the popups can be seen. `composer-chips` starts
 * with a draft of every chip kind.
 */
import type { CommandView } from '@localix-code/contracts'
import type { Draft } from '@localix-code/ui'

import { CWD, listState, session, user } from './fixtures.ts'
import { OPTIONS } from './real-options.ts'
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
  ],
}

function composerStory(now: number, draft: Draft | null): Story {
  const view = session(
    'c1',
    [user('u1', 'Make the sync retry back off exponentially.', now - 60_000)],
    {
      options: OPTIONS,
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

export const COMPOSER_STORIES: Readonly<Record<string, (now: number) => Story>> = {
  composer: (now) => composerStory(now, null),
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
