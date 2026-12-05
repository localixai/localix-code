/**
 * The composer's popup: what the caret asks for (`@` context or `/` commands), the rows for it,
 * which one is active, and closing it. Mentions come from the host (`use-mentions.ts`) at the
 * level the person drilled into (`mention-levels.ts`), which a new `@` token resets; commands are
 * the session's own, filtered here.
 */
import type { CommandView, Crumb, Suggestion } from '@localix-code/contracts'
import { useCallback, useRef, useState } from 'react'

import type { Trigger, TriggerKind } from '../lib/composer-text.ts'
import { filterCommands, findTrigger } from '../lib/composer-text.ts'
import type { LevelMove, Levels } from './mention-levels.ts'
import { currentScope, moveLevels, shownCrumbs } from './mention-levels.ts'
import type { Mentions } from './use-mentions.ts'
import { useMentions } from './use-mentions.ts'

export type Suggestions =
  | {
      readonly kind: 'mention'
      readonly trigger: Trigger
      readonly items: readonly Suggestion[]
      readonly waiting: boolean
      readonly fresh: boolean
      readonly partial: boolean
      /** The levels below the top; empty at the top. */
      readonly levels: Levels
      /** The breadcrumb's path, below the top. */
      readonly crumbs: readonly Crumb[]
    }
  | {
      readonly kind: 'command'
      readonly trigger: Trigger
      readonly items: readonly CommandView[]
      /** Whether the agent has said any commands yet: none known reads "No commands yet". */
      readonly known: boolean
    }

export interface Suggest {
  readonly open: Suggestions | null
  readonly active: number
  readonly setActive: (index: number) => void
  /** Reads the text at the caret again (after typing, a click, a selection). */
  readonly refresh: (text: string, caret: number) => void
  /** Escape or an accepted row: this token's list stays shut until the caret leaves it. */
  readonly close: () => void
  /**
   * The field lost or got the focus: the list hides while the focus is away and comes back with
   * it, so a moment in the editor (a file it opened, a menu) does not shut the list for good.
   */
  readonly focus: (focused: boolean) => void
  /** Ctrl+Space: the list again for the token at the caret, after Escape shut it. */
  readonly reopen: () => void
  /** Into a level, back out of one, or to a crumb's; asks again for `query` there. */
  readonly move: (move: LevelMove, query: string) => void
}

const sameTrigger = (a: Trigger | null, b: Trigger | null): boolean =>
  a?.trigger === b?.trigger && a?.query === b?.query && a?.start === b?.start

type Builders = {
  readonly [K in TriggerKind]: (
    trigger: Trigger,
    commands: readonly CommandView[],
    mentions: Mentions,
    levels: Levels,
  ) => Suggestions | null
}

const BUILD: Builders = {
  mention: (trigger, _, mentions, levels) => ({
    kind: 'mention',
    trigger,
    items: mentions.rows,
    waiting: mentions.waiting,
    fresh: mentions.fresh,
    partial: mentions.partial,
    levels,
    crumbs: shownCrumbs(levels, mentions.crumbs),
  }),
  // An agent that has not said its commands yet still answers "/": the list opens and says so,
  // rather than nothing happening (its commands come once it answers, or with its first chat).
  command: (trigger, commands) => ({
    kind: 'command',
    trigger,
    items: filterCommands(commands, trigger.query),
    known: commands.length > 0,
  }),
}

const ASKS: { readonly [K in TriggerKind]: boolean } = { mention: true, command: false }

export function useSuggest(commands: readonly CommandView[]): Suggest {
  const [trigger, setTrigger] = useState<Trigger | null>(null)
  const current = useRef<Trigger | null>(null)
  const [active, setActive] = useState(0)
  const [dismissed, setDismissed] = useState<number | null>(null)
  const [focused, setFocused] = useState(true)
  const mentions = useMentions()
  const { ask, forget } = mentions
  const levelsRef = useRef<Levels>([])
  const [levels, setLevels] = useState<Levels>([])
  const setLevelsNow = useCallback((next: Levels) => {
    levelsRef.current = next
    setLevels(next)
  }, [])
  const refresh = useCallback(
    (text: string, caret: number) => {
      const next = findTrigger(text, caret)
      const now = current.current
      setDismissed((at) => (next?.start === at ? at : null))
      if (sameTrigger(now, next)) return
      if (now?.start !== next?.start) {
        forget()
        setLevelsNow([])
      }
      current.current = next
      setTrigger(next)
      setActive(0)
      if (next && ASKS[next.trigger]) ask(next.query, currentScope(levelsRef.current))
    },
    [ask, forget, setLevelsNow],
  )
  const close = useCallback(() => {
    setDismissed(current.current?.start ?? null)
    setLevelsNow([])
  }, [setLevelsNow])
  const reopen = useCallback(() => {
    const now = current.current
    setDismissed(null)
    if (now && ASKS[now.trigger]) ask(now.query, currentScope(levelsRef.current))
  }, [ask])
  const move = useCallback(
    (step: LevelMove, query: string) => {
      const next = moveLevels(levelsRef.current, step)
      setLevelsNow(next)
      setActive(0)
      forget()
      ask(query, currentScope(next))
    },
    [ask, forget, setLevelsNow],
  )
  const open =
    trigger && focused && trigger.start !== dismissed
      ? BUILD[trigger.trigger](trigger, commands, mentions, levels)
      : null
  return { open, active, setActive, refresh, close, focus: setFocused, reopen, move }
}
