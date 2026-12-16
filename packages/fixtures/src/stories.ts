/**
 * The dev page's stories: a starting state, a route, and ops on a timeline, so the ui can be seen
 * doing what the daemon makes it do (a reply streaming, a tool chain with a diff and a terminal, a
 * question, a long session, the daemon missing, a reply that failed). `?story=<name>` picks one; `&settled` plays the
 * whole timeline at once, for a still screenshot.
 */
import type { Route, SessionView } from '@localix-code/contracts'
import { askId, promptKey } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { AGENTS_STORIES } from './agents-stories.ts'
import { LOG_STORIES } from './log-stories.ts'
import { ASK_STORIES } from './ask-stories.ts'
import { COMPOSER_STORIES } from './composer-story.ts'
import {
  CWD,
  EDITOR_HOST,
  iid,
  listState,
  must,
  session,
  sid,
  terminal,
  tool,
  user,
} from './fixtures.ts'
import { editBody, TEST_OUTPUT, turn } from './scenes.ts'
import type { Beat, Story } from './story-types.ts'
import { streamBeats } from './stream-story.ts'
import { TRANSCRIPT_STORIES } from './transcript-stories.ts'

const S1 = sid('s1')
const route: Route = { kind: 'session', session: S1 }

function sessionStory(now: number, view: SessionView, beats: readonly Beat[] = []): Story {
  const base = listState(now)
  return {
    state: { ...base, open: { [view.id]: view } },
    route: { kind: 'session', session: view.id },
    beats,
  }
}

function chainItems(now: number) {
  return [
    user('u1', 'Make the sync retry back off exponentially, with a cap and jitter.', now - 60_000),
    tool('read1', {
      title: 'Read retry.ts',
      tool: 'read',
      locations: [{ path: `${CWD}/src/sync/retry.ts`, line: null }],
      startedAt: now,
      endedAt: now + 400,
    }),
  ]
}

/** Nothing known yet, in the editor: the state before the first snapshot, its host said. */
const BARE = { ...EMPTY_STATE, host: EDITOR_HOST }

const STORIES: Readonly<Record<string, (now: number) => Story>> = {
  ...COMPOSER_STORIES,
  ...TRANSCRIPT_STORIES,
  ...AGENTS_STORIES,
  ...LOG_STORIES,
  ...ASK_STORIES,
  list: (now) => ({ state: listState(now), route: { kind: 'home' }, beats: [] }),
  'list-empty': (now) => ({
    state: {
      ...listState(now),
      workspace: {
        folders: [{ name: 'fresh', path: '/Users/dev/code/fresh' }],
        problems: { errors: 0, warnings: 0 },
        changes: 0,
        git: null,
        gitKnown: true,
      },
    },
    route: { kind: 'home' },
    beats: [],
  }),
  many: (now) => {
    const base = listState(now)
    const many = Array.from({ length: 1000 }, (_, n) => ({
      ...(base.sessions[n % base.sessions.length] ?? base.sessions[0]),
      id: sid(`m${n}`),
      title: `Chat ${n}: ${base.sessions[n % base.sessions.length]?.title ?? ''}`,
      cwd: n % 3 === 0 ? CWD : `/Users/dev/code/project-${n % 40}`,
      updatedAt: now - n * 3_600_000,
    }))
    return {
      state: { ...base, sessions: many as typeof base.sessions },
      route: { kind: 'home' },
      beats: [],
    }
  },
  // The chat list, as the History action opens it: full, with nothing in this workspace, and a
  // search that finds nothing.
  chats: (now) => ({ ...story('list', now), screen: 'history' }),
  'chats-empty': (now) => ({ ...story('list-empty', now), screen: 'history' }),
  'chats-no-match': (now) => ({
    ...story('list', now),
    screen: 'history',
    keys: ['wait', '=zzzz'],
  }),
  // Sessions localixd found in the agents' own lists (started in a terminal, another app) fold
  // under Other Sessions at the list's foot (TERM-135); the running one stays with the rest.
  'chats-others': (now) => {
    const base = story('list', now)
    const found = new Set(['s1', 's3', 's6', 's8'])
    const sessions = base.state.sessions.map((row) =>
      found.has(row.id) ? { ...row, origin: 'found' as const } : row,
    )
    return { ...base, state: { ...base.state, sessions }, screen: 'history' }
  },
  starting: () => ({ state: BARE, route: { kind: 'home' }, beats: [] }),
  missing: () => ({
    state: { ...BARE, connection: { ...EMPTY_STATE.connection, phase: 'missing' } },
    route: { kind: 'home' },
    beats: [],
  }),
  failed: () => ({
    state: {
      ...BARE,
      connection: {
        ...EMPTY_STATE.connection,
        phase: 'failed',
        problem: {
          title: 'localixd speaks another protocol',
          detail:
            'This extension speaks protocol 2; localixd 0.2.1 speaks protocol 1.\nUpdate localixd, then retry.',
          actions: ['install-terminal', 'update-extension', 'show-extension', 'logs'],
        },
      },
    },
    route: { kind: 'home' },
    beats: [],
  }),
  stream: (now) =>
    sessionStory(
      now,
      session('s1', [
        user('u1', 'Make the sync retry back off exponentially, with a cap and jitter.', now),
      ]),
      streamBeats(now),
    ),
  permission: (now) =>
    sessionStory(
      now,
      session(
        's1',
        [
          ...chainItems(now),
          tool('edit1', {
            title: 'Edit retry.ts',
            tool: 'edit',
            status: 'paused',
            body: [editBody()],
            locations: [{ path: `${CWD}/src/sync/retry.ts`, line: 17 }],
          }),
        ],
        {
          turn: { state: 'waiting', since: now, stopReason: null },
          asks: [
            {
              kind: 'permission',
              id: must(askId('a1')),
              title: 'Edit src/sync/retry.ts and src/sync/options.ts',
              tool: iid('edit1'),
              options: [
                { id: 'once', name: 'Allow', choice: 'allow_once' },
                { id: 'always', name: 'Allow for this chat', choice: 'allow_always' },
                { id: 'no', name: 'Deny', choice: 'reject_once' },
              ],
            },
          ],
        },
      ),
    ),
  form: (now) =>
    sessionStory(
      now,
      session('s1', chainItems(now), {
        turn: { state: 'waiting', since: now, stopReason: null },
        asks: [
          {
            kind: 'form',
            id: must(askId('a2')),
            message: 'How should the retry behave?',
            fields: [
              {
                name: 'attempts',
                title: 'Attempts',
                description: 'How many times to try before giving up',
                type: 'integer',
                required: true,
                secret: false,
                choices: [],
                initial: 5,
              },
              {
                name: 'strategy',
                title: 'Strategy',
                description: null,
                type: 'choice',
                required: true,
                secret: false,
                choices: [
                  { value: 'exp', label: 'Exponential', description: null },
                  { value: 'linear', label: 'Linear', description: null },
                ],
                initial: 'exp',
              },
              {
                name: 'jitter',
                title: 'Add jitter',
                description: null,
                type: 'boolean',
                required: false,
                secret: false,
                choices: [],
                initial: true,
              },
            ],
          },
        ],
      }),
    ),
  long: (now) =>
    sessionStory(
      now,
      session('s1', Array.from({ length: 60 }, (_, n) => turn(n, now)).flat(), { history: 'more' }),
    ),
  queue: (now) =>
    sessionStory(
      now,
      session(
        's1',
        [
          ...chainItems(now),
          tool('run1', {
            title: 'Run tests',
            tool: 'execute',
            status: 'running',
            body: [terminal('bun test', TEST_OUTPUT.slice(0, 200), null)],
            startedAt: now - 8000,
            endedAt: null,
          }),
        ],
        {
          turn: { state: 'running', since: now - 9000, stopReason: null },
          queue: [
            {
              key: must(promptKey('k1')),
              parts: [{ kind: 'text', text: 'Then update the README with the new options' }],
            },
          ],
        },
      ),
    ),
  'queue-held': (now) =>
    sessionStory(
      now,
      session(
        's1',
        [
          ...chainItems(now),
          tool('run1', {
            title: 'Run tests',
            tool: 'execute',
            status: 'running',
            body: [terminal('bun test', TEST_OUTPUT.slice(0, 200), null)],
            startedAt: now - 8000,
            endedAt: null,
          }),
        ],
        {
          turn: { state: 'idle', since: now - 9000, stopReason: 'cancelled' },
          queueHeld: true,
          queue: [
            {
              key: must(promptKey('k1')),
              parts: [{ kind: 'text', text: 'Then update the README with the new options' }],
            },
            {
              key: must(promptKey('k2')),
              parts: [{ kind: 'text', text: 'And add a test for the cap' }],
            },
          ],
        },
      ),
    ),
  'failed-reply': (now) => {
    const asked = 'Make the sync retry back off exponentially, with a cap and jitter.'
    return sessionStory(
      now,
      session(
        's1',
        [
          user('u1', asked, now - 20_000),
          {
            kind: 'notice',
            id: iid('n1'),
            subagent: null,
            level: 'error',
            text: 'The prompt was not sent: Internal error (the agent stopped)',
            retry: [{ kind: 'text', text: asked }],
          },
        ],
        { turn: { state: 'idle', since: now - 18_000, stopReason: null } },
      ),
    )
  },
}

/** Every story's name, in the order they are listed. */
export const STORY_NAMES: readonly string[] = Object.keys(STORIES)

export function story(name: string, now: number): Story {
  return (STORIES[name] ?? STORIES['list'] ?? (() => ({ state: BARE, route, beats: [] })))(now)
}
