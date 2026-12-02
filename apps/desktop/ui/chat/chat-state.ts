//! The chat's snapshot, which React draws: what a chat starts with, and the shapes of what it
//! keeps. Protocol values in it are the SDK's types or the chat's own made from them
//! (`protocol.ts`).
import type {
  AvailableCommand,
  HarnessesPreparingNotification,
  HarnessSummary,
  HarnessUsage,
  UsageUpdate,
} from '@localix-ai/localixd-sdk'
import type { States } from './background'
import { contextState } from './context'
import type { Ref } from './prompt-blocks'
import type { Ask, Listed, Option } from './protocol'
import type { Queued } from './queue'
import type { Subs } from './subagents'
import type { Entry, Totals } from './transcript'

/** A button of a status line: its words, its glyph, what it does. */
export type Action = readonly [string, string, () => unknown]

/** The one line over the chat that says how its link stands. */
export interface Status {
  readonly words: string
  readonly detail?: string
  readonly tone?: string
  readonly icon?: string
  readonly code?: string
  readonly command?: string
  readonly actions?: readonly Action[]
  /** How far a long step has come: the steps ended of all. */
  readonly progress?: { readonly done: number; readonly total: number }
}

/** A message: its words and its refs; a string is words alone. */
export type Message = string | { readonly text?: string; readonly refs?: readonly Ref[] }

export const empty = () => ({
  folder: '', session: null as string | null, sessions: [] as Listed[], linked: false, busy: false,
  switching: false, unsent: true, title: 'New Chat', entries: [] as Entry[], asks: [] as Ask[],
  status: null as Status | null, started: 0, configuring: false,
  pending: null as { configId: string; value: string | boolean } | null, options: [] as Option[],
  commands: [] as readonly AvailableCommand[], context: null as UsageUpdate | null, totals: null as Totals | null,
  icons: {} as Record<string, string | undefined>, focus: 0, thread: 0,
  toast: null as { label: string; detail?: string } | null, harnesses: [] as readonly HarnessSummary[],
  preparing: null as HarnessesPreparingNotification | null, usage: {} as Record<string, HarnessUsage>,
  queue: [] as Queued[], paused: false, stopping: false, turn: null as Totals | null, subs: {} as Subs,
  states: {} as States, viewing: null as string | null, activity: null as Entry['id'] | null,
  ...contextState(),
})

export type ChatState = ReturnType<typeof empty>

// Listeners hear of changes once per frame: a streamed reply arrives in many small frames, and
// the page draws what they add up to, not each one. The snapshot itself is always current.
export const nextFrame = (run: () => void) =>
  typeof requestAnimationFrame === 'function' ? requestAnimationFrame(run) : setTimeout(run, 16)
