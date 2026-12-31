/**
 * Made-up view state for the dev page: harnesses, sessions, transcript items and options, built
 * by small helpers so each story reads as what it shows. Never shipped: the build's entry is
 * `main.tsx`, which imports nothing from here.
 */
import type {
  HostView,
  ConnectionView,
  HarnessView,
  Item,
  ItemId,
  SessionRow,
  SessionView,
  ToolBody,
  ToolItem,
  ViewState,
} from '@localix-code/contracts'
import {
  ACTIONS,
  CONTEXT_KINDS,
  harnessId,
  HOST_SHOWN_INTENTS,
  itemId,
  OPTIONAL_HOST_INTENTS,
  sessionId,
} from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { APP_PICTURES } from './app-pictures.ts'
import { planLimits, SESSION_USAGE } from './fake-usage.ts'
import { DRAFT_OPTIONS, OPTIONS } from './real-options.ts'

export function must<T>(value: T | null): T {
  if (value === null) throw new Error('a fixture id was empty')
  return value
}

export const sid = (raw: string) => must(sessionId(raw))
export const iid = (raw: string): ItemId => must(itemId(raw))

const ICON_A =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M8 1.5 9.6 6.4 14.5 8 9.6 9.6 8 14.5 6.4 9.6 1.5 8 6.4 6.4z" fill="#d97757"/></svg>'
const ICON_B =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="5.5" fill="none" stroke="#9d9d9d" stroke-width="1.6"/><path d="M5.5 8h5" stroke="#9d9d9d" stroke-width="1.6" stroke-linecap="round"/></svg>'

const HARNESSES: readonly HarnessView[] = [
  {
    id: must(harnessId('claude')),
    name: 'Claude Code',
    state: 'ready',
    icon: ICON_A,
    source: 'installed',
    removable: true,
    signIn: [{ id: 'claude-login', name: 'Sign in', description: null, kind: 'agent' }],
  },
  {
    id: must(harnessId('codex')),
    name: 'Codex',
    state: 'ready',
    icon: ICON_B,
    source: 'installed',
    removable: true,
    signIn: [],
  },
  {
    id: must(harnessId('opencode')),
    name: 'OpenCode',
    state: 'ready',
    icon: null,
    source: 'detected',
    removable: false,
    signIn: [],
  },
  {
    id: must(harnessId('localix-cli')),
    name: 'Localix CLI',
    state: 'ready',
    icon: null,
    source: 'installed',
    removable: true,
    signIn: [],
  },
  {
    id: must(harnessId('antigravity-acp')),
    name: 'Antigravity',
    state: 'missing',
    icon: null,
    source: 'installed',
    removable: true,
    signIn: [],
  },
]

/** The editor as a host: every optional intent answered, diffs shown, every context read. */
export const EDITOR_HOST: HostView = {
  intents: [...OPTIONAL_HOST_INTENTS, ...HOST_SHOWN_INTENTS],
  context: CONTEXT_KINDS,
  bindings: {
    'localix.focus': { key: 'ctrl+shift+alt+l', mac: 'ctrl+cmd+l' },
    'localix.addSelection': { key: 'ctrl+shift+alt+k', mac: 'ctrl+cmd+k' },
  },
  dropHint: 'Hold Shift while dragging files from VS Code',
  daemon: ACTIONS,
}

const READY: ConnectionView = {
  phase: 'ready',
  daemon: { version: '0.4.0', protocol: 2 },
  problem: null,
  harnesses: HARNESSES,
  denied: [],
}

export const CWD = '/Users/dev/code/atlas'
const HOUR = 3_600_000

function rows(now: number): SessionRow[] {
  const claude = { id: HARNESSES[0]?.id ?? must(harnessId('claude')), name: 'Claude Code' }
  const codex = { id: HARNESSES[1]?.id ?? must(harnessId('codex')), name: 'Codex' }
  const row = (
    id: string,
    title: string,
    ago: number,
    extra: Partial<SessionRow> = {},
  ): SessionRow => ({
    id: sid(id),
    title,
    cwd: CWD,
    harness: claude,
    turn: 'idle',
    updatedAt: now - ago,
    orderAt: now - ago,
    createdAt: now - ago - HOUR,
    ...extra,
  })
  return [
    row('s1', 'Make the sync retry back off exponentially', 0.02 * HOUR, { turn: 'running' }),
    row('s2', 'Review the auth middleware changes', 0.6 * HOUR, {
      turn: 'waiting',
      harness: codex,
    }),
    row('s9', 'Rename the config loader', 0.02 * HOUR),
    row('s10', 'Answer the invoice from the printers', 1.4 * HOUR, {
      app: { id: 'com.apple.mail', name: 'Mail' },
    }),
    row('s11', 'Compare the two offers', 2 * HOUR, {
      harness: codex,
      app: { id: 'com.apple.Safari', name: 'Safari' },
    }),
    row('s3', 'Why does the release build fail on Linux?', 2.5 * HOUR),
    row('s4', 'Add a dark theme to the settings page', 26 * HOUR, { cwd: '/Users/dev/code/site' }),
    row('s5', 'Port the CSV importer to streams', 30 * HOUR, { harness: codex }),
    row('s6', 'Flaky test in queue.spec.ts', 4 * 24 * HOUR),
    row('s7', 'Draft the migration plan for Postgres 18', 12 * 24 * HOUR, {
      cwd: '/Users/dev/code/infra',
    }),
    row('s8', 'Explain the scheduler’s lock ordering', 40 * 24 * HOUR),
  ]
}

export function listState(now: number): ViewState {
  return {
    ...EMPTY_STATE,
    host: EDITOR_HOST,
    connection: READY,
    sessions: rows(now),
    listing: 'complete',
    limits: planLimits(now),
    draft: {
      harness: HARNESSES[0]?.id ?? null,
      options: DRAFT_OPTIONS,
      commands: [],
      loading: false,
    },
    apps: APP_PICTURES,
    favourites: ['claude/opus', 'codex/gpt-6.2-sol', 'opencode/google/gemini-3.8-flash'],
    // The welcome was seen in every place, as localixd would say: the dev page opens on the list.
    flags: {
      'welcome-seen.vscode': true,
      'welcome-seen.desktop': true,
      'welcome-seen.mobile': true,
    },
    settings: {
      ...EMPTY_STATE.settings,
      recentModels: [
        'claude/sonnet',
        'codex/gpt-6.2-sol',
        'claude/opus',
        'opencode/anthropic/claude-sonnet-5.5',
      ],
    },
    workspace: {
      folders: [
        { name: 'atlas', path: CWD },
        { name: 'site', path: '/Users/dev/code/site' },
      ],
      problems: { errors: 3, warnings: 2 },
      changes: 4,
      git: { branch: 'fix-cart', head: '0123abc', ahead: 2, behind: 0, added: null, removed: null },
      gitKnown: true,
    },
  }
}

export function session(
  id: string,
  items: readonly Item[],
  extra: Partial<SessionView> = {},
): SessionView {
  return {
    id: sid(id),
    title: 'Make the sync retry back off exponentially',
    cwd: CWD,
    harness: { id: HARNESSES[0]?.id ?? must(harnessId('claude')), name: 'Claude Code' },
    open: 'live',
    // Finished a minute and a half ago, so the turn's footer has a time to show.
    turn: { state: 'idle', since: Date.now() - 90_000, stopReason: 'end_turn' },
    items,
    subagents: [],
    background: [],
    asks: [],
    queueHeld: null,
    options: OPTIONS,
    commands: [
      { name: 'review', description: 'Review the current changes', hint: null, skill: false },
      { name: 'compact', description: 'Compact the conversation', hint: null, skill: false },
      {
        name: 'init',
        description: 'Write an AGENTS.md for this repository',
        hint: null,
        skill: false,
      },
      {
        name: 'frontend-design',
        description: 'Design guidance for UI work',
        hint: null,
        skill: true,
      },
    ],
    plan: [],
    usage: SESSION_USAGE,
    history: 'complete',
    queue: [],
    suggestions: [],
    ...extra,
  }
}

export const user = (id: string, text: string, at: number | null = null): Item => ({
  kind: 'user',
  subagent: null,
  id: iid(id),
  parts: [{ kind: 'text', text }],
  at,
  echo: 'confirmed',
})

export const text = (id: string, markdown: string, streaming = false): Item => ({
  kind: 'text',
  subagent: null,
  id: iid(id),
  markdown,
  streaming,
})

export const thought = (
  id: string,
  markdown: string,
  startedAt: number,
  endedAt: number | null,
): Item => ({
  kind: 'thought',
  subagent: null,
  id: iid(id),
  markdown,
  streaming: endedAt === null,
  startedAt,
  endedAt,
})

export function tool(
  id: string,
  fields: Partial<ToolItem> & Pick<ToolItem, 'title' | 'tool'>,
): ToolItem {
  return {
    kind: 'tool',
    subagent: null,
    id: iid(id),
    status: 'completed',
    body: [],
    locations: [],
    input: null,
    output: null,
    cancellable: false,
    rest: 'here',
    parent: null,
    startedAt: null,
    endedAt: null,
    ...fields,
  }
}

export function terminal(command: string, output: string, code: number | null): ToolBody {
  return {
    kind: 'terminal',
    terminal: `t-${command.length}`,
    command,
    cwd: CWD,
    output,
    exit: code === null ? null : { code, signal: null },
  }
}
