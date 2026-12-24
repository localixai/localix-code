/**
 * Everything the catalogue shows, in groups (TERM-123, owner 2026-12-14): the foundations, the
 * primitives, the dialogs (stories and questions), the steps of signing in, the terminal's states,
 * a web page's, and the screens, the fixtures' stories sorted by what they show. Each entry is a frame of its
 * own, its address the one the page opens alone; how it is laid out (`fit`): a page of
 * specimens, a window, or a screen at several widths. A story no group names lands in Other, so
 * a new one is never lost (`entries.test.ts` keeps Other empty).
 */
import { STORY_NAMES, TERMINAL_STATE_NAMES } from '@localix-code/fixtures'

import { CONTROLS } from './control-frame.tsx'
import { FOUNDATIONS } from './foundation-frame.tsx'
import { PAGE_STATES } from './page-frame.tsx'
import type { Shown } from './shown-entries.ts'
import { SHOWN } from './shown-entries.ts'
import { WINDOWS } from './window-entries.ts'

/** How a frame is laid out: specimens down a page, one window, or a screen at several widths. */
type Fit = 'page' | 'window' | 'widths'

export interface Entry {
  /** Unique across the catalogue: its kind and its name (`control:buttons`). */
  readonly id: string
  readonly label: string
  readonly group: string
  /** The frame's address alone, without the look. */
  readonly src: string
  readonly fit: Fit
}

/** The dialogs: the stories (a picture in motion), then the questions (a head). */
const DIALOGS = [
  ['?dialog=add', 'Add Another Computer, no machine in use', 'Stories'],
  ['?dialog=add-watch', 'Add Another Computer (press its events)', 'Flows'],
  ['?dialog=add-watch&heard=nothing', 'Add Another Computer, the line', 'Flows'],
  ['?dialog=add-code&heard=waits', 'Add Another Computer, it asks', 'Flows'],
  ['?dialog=add-code&heard=asks', 'Add Another Computer, its code', 'Flows'],
  ['?dialog=add-watch&heard=joined', 'Add Another Computer, joined', 'Flows'],
  ['?dialog=add-watch&heard=online', 'Add Another Computer, online', 'Flows'],
  ['?gate=join', 'Allow This Browser', 'Stories'],
  ['?gate=join-code', 'Allow This Browser, its code', 'Stories'],
  ['?gate=join-code-timed', 'Allow This Browser, its code and its time', 'Stories'],
  ['?dialog=shell-off', 'Terminals Are Off', 'Stories'],
  ['?dialog=add-server', 'Add Computer on a phone, its two places', 'Stories'],
  ['?dialog=add-computer-out', 'Add Computer on the computer, signed out', 'Stories'],
  ['?dialog=server', 'A phone server, its sheet', 'Stories'],
  ['?dialog=remove', 'Remove', 'Questions'],
  ['?dialog=link', 'A link asks where it opens', 'Questions'],
  ['?dialog=link-outside', 'A mail link asks', 'Questions'],
  ['?dialog=rename', 'Rename', 'Questions'],
  ['?dialog=allow', 'Allow by a code', 'Questions'],
  ['?dialog=access', 'A device asks for a terminal', 'Questions'],
  ['?gate=join-stopped', 'Ask Again', 'Questions'],
  ['?gate=join-limited', 'Ask Again, after a wait', 'Questions'],
] as const

/** The phone's first server set up, each state alone (`phone-story.tsx`). */
const PHONE_SETUP = [
  ['0', 'Installing, the first step'],
  ['4', 'Installing, half way'],
  ['stopped', 'Installing, stopped'],
  ['ready', 'Installed, ready'],
] as const

const SIGN_IN = [
  ['sign-in', 'Sign in'],
  ['waiting', 'Finishing in the browser'],
  ['stopped', 'Stopped'],
  ['add-computer', 'Add Your Computer'],
] as const

/** The screens' groups, each the fixtures' stories that show it. */
const SCREENS: Readonly<Record<string, readonly string[]>> = {
  Chat: [
    'chat-new',
    'composer',
    'composer-risky',
    'composer-long-model',
    'composer-few',
    'composer-chips',
    'draft-loading',
    'stream',
    'long',
    'long-turn',
    'links',
    'markdown',
    'interactive',
    'pictures',
    'changes',
    'history-loading',
    'history-more',
    'history-cut',
    'queue',
    'queue-held',
    'failed-reply',
    'usage-warning',
    'plan-silent',
    'subagents',
    'subagent-session',
  ],
  Questions: [
    'questions',
    'permission',
    'form',
    'subagent-ask',
    'run-ask',
    'multiline-run-ask',
    'long-run-ask',
    'shop-work',
    'shop-ask',
    'shop-run',
    'shop-done',
    'shop-refused',
    'shop-other-0',
    'shop-other-1',
    'shop-other-2',
    'shop-other-3',
    'link-ask',
  ],
  'Model picker': ['picker-signin', 'picker-waiting', 'picker-failed', 'picker-not-installed'],
  'Remote access': ['remote-off', 'remote-on', 'remote-signed-out', 'remote-hint'],
  Sessions: ['list', 'list-empty', 'many', 'chats', 'chats-empty', 'chats-no-match'],
  Account: [
    'account',
    'account-request',
    'account-request-waiting',
    'account-signed-out',
    'account-signing-in',
    'sign-in-reply',
    'chats-account',
    'chats-account-initial',
    'chats-signed-out',
    'chats-signing-in',
  ],
  'Machine and agents': [
    'daemon',
    'daemon-log',
    'daemon-log-long',
    'daemon-log-reading',
    'daemon-log-empty',
    'daemon-log-missed',
    'starting',
    'missing',
    'failed',
    'agents',
    'agents-accounts',
    'agents-work',
    'agents-installing',
    'agents-own-added',
    'agents-failed',
    'agents-registry-long',
  ],
  'Agent sign-in': [
    'agents-signin-page',
    'agents-signin-code',
    'agents-signin-menu',
    'agents-signin-checking',
    'agents-signin-silent',
    'agents-signin-out',
    'agents-signin-refused',
    'agents-signin-unsaid',
    'agents-signin-unknown',
  ],
}

/** The composer's unified control for model and agent options, by the start of its name. */
const AGENT = 'Model:'

/** What a control opens, drawn open (owner 2026-12-14: the model picker's rows were crooked where
 *  no frame showed it): a story, what is pressed or pointed at in it (`frame.tsx`), the label,
 *  and the screens' group it shows a part of. */
const OPENED: readonly (Shown & {
  readonly story: string
  readonly label: string
  readonly group: string
})[] = [
  { story: 'composer', press: ['Model:'], label: 'Model picker', group: 'Model picker' },
  {
    story: 'composer',
    press: ['Model:', 'Favourites'],
    label: 'Model picker, favourites',
    group: 'Model picker',
  },
  {
    story: 'composer',
    press: ['Model:', 'Codex'],
    label: 'Model picker, another agent',
    group: 'Model picker',
  },
  { story: 'composer', press: [AGENT, 'ModeAsk'], label: 'Agent options, Mode', group: 'Opened' },
  {
    story: 'composer',
    press: [AGENT, 'EffortHigh'],
    label: 'Agent options, Effort',
    group: 'Opened',
  },
  {
    story: 'composer',
    press: [AGENT, 'AgentDefault'],
    label: 'Agent options, Agent',
    group: 'Opened',
  },
  { story: 'composer-few', press: [AGENT], label: 'Agent options, few', group: 'Opened' },
  {
    story: 'composer',
    press: ['Add to the message'],
    label: 'Add to the message',
    group: 'Opened',
  },
  { story: 'composer', point: '17% context used', label: 'Context used', group: 'Opened' },
  { story: 'list', press: ['Usage'], label: 'Usage', group: 'Opened' },
  {
    story: 'account-request',
    press: ['Limit this device'],
    label: 'Account, a device asks, limited',
    group: 'Account',
  },
]

/** A story's address with what its frame presses and points at. */
function address(story: string, shown: Shown | undefined): string {
  const presses = (shown?.press ?? []).map((each) => `&press=${encodeURIComponent(each)}`)
  const point = shown?.point === undefined ? '' : `&point=${encodeURIComponent(shown.point)}`
  return `?story=${encodeURIComponent(story)}${presses.join('')}${point}`
}

function opened(): readonly Entry[] {
  return OPENED.map((each) => ({
    id: `opened:${each.label}`,
    label: each.label,
    group: `Screens · ${each.group}`,
    src: address(each.story, each),
    fit: 'widths' as const,
  }))
}

/** Words for a story's name: `chats-no-match` reads `Chats no match`. */
const said = (name: string): string => {
  const words = name.replaceAll('-', ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

function screens(): readonly Entry[] {
  const placed = new Set(Object.values(SCREENS).flat())
  const groups = { ...SCREENS, Other: STORY_NAMES.filter((name) => !placed.has(name)) }
  return Object.entries(groups).flatMap(([group, names]) =>
    names
      .filter((name) => STORY_NAMES.includes(name))
      .map((name) => ({
        id: `story:${name}`,
        label: SHOWN[name]?.label ?? said(name),
        group: `Screens · ${group}`,
        src: address(name, SHOWN[name]),
        fit: 'widths' as const,
      })),
  )
}

export const ENTRIES: readonly Entry[] = [
  ...Object.entries(FOUNDATIONS).map(([name, { label }]) => ({
    id: `foundation:${name}`,
    label,
    group: 'Foundations',
    src: `?foundation=${name}`,
    fit: 'page' as const,
  })),
  ...Object.entries(CONTROLS).map(([name, { label }]) => ({
    id: `control:${name}`,
    label,
    group: 'Primitives',
    src: `?control=${name}`,
    fit: 'page' as const,
  })),
  ...DIALOGS.map(([src, label, kind]) => ({
    id: `dialog:${src.slice(1)}`,
    label,
    group: `Dialogs · ${kind}`,
    src,
    fit: 'window' as const,
  })),
  ...PHONE_SETUP.map(([at, label]) => ({
    id: `phone-setup:${at}`,
    label,
    group: 'Phone · First server',
    src: `?control=phone-install&at=${at}`,
    fit: 'window' as const,
  })),
  ...SIGN_IN.map(([step, label]) => ({
    id: `gate:${step}`,
    label,
    group: 'Signing in',
    src: `?gate=${step}`,
    fit: 'window' as const,
  })),
  ...TERMINAL_STATE_NAMES.map((state) => ({
    id: `terminal:${state}`,
    label: said(state),
    group: 'Terminal',
    src: `?terminal=${state}`,
    fit: 'window' as const,
  })),
  ...PAGE_STATES.map((state) => ({
    id: `page:${state}`,
    label: said(state),
    group: 'Web page',
    src: `?page=${state}`,
    fit: 'window' as const,
  })),
  ...WINDOWS.map(([state, press, label]) => ({
    id: `window:${label}`,
    label,
    group: 'Window',
    src: `?window=${state}${press.map((each) => `&press=${encodeURIComponent(each)}`).join('')}`,
    fit: 'window' as const,
  })),
  ...screens(),
  ...opened(),
]

/** The groups in the order their entries come. */
export const GROUPS: readonly string[] = [...new Set(ENTRIES.map((entry) => entry.group))]
