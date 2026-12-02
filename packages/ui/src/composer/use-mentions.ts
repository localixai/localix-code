/**
 * The `@` rows, asked of the host: each query gets a running number so a late answer to an older
 * one is dropped, and typing pauses briefly before asking. While a newer query waits, the rows of
 * the last answer stay (no flicker between keystrokes); `waiting` says one is out.
 */
import type { Crumb, Suggestion } from '@localix-code/contracts'
import { useCallback, useEffect, useRef, useState } from 'react'

import { useHost } from '../host.tsx'
import { refKey } from './draft-parts.ts'
import { listenTo } from './signals.ts'

/** How long typing pauses before the host is asked. */
const MENTION_DELAY = 60

export interface Mentions {
  readonly rows: readonly Suggestion[]
  readonly partial: boolean
  /** A query is out and its answer has not come. */
  readonly waiting: boolean
  /** No answer has come since the popup opened. */
  readonly fresh: boolean
  /** The path the host says the rows are at. */
  readonly crumbs: readonly Crumb[]
  /** Asks for the rows of `text` at `scope` (null: the top). */
  readonly ask: (text: string, scope: string | null) => void
  readonly forget: () => void
}

/** What tells two rows apart: the ref they attach, else the level they open. */
export const rowKey = (row: Suggestion): string =>
  row.ref ? refKey(row.ref) : `scope:${row.scope ?? ''}:${row.label}`

/**
 * Rows grouped as the host ranked them: each group kept together, the groups in the order of
 * their first row (typed, files come before context; empty, open editors, recent files, then
 * context), each group in the host's order, and each ref once, where it first came (an open
 * editor is not listed again under files).
 */
export function byGroup(rows: readonly Suggestion[]): readonly Suggestion[] {
  const seen = new Set<string>()
  const groups = new Map<Suggestion['group'], Suggestion[]>()
  for (const row of rows) {
    const key = rowKey(row)
    if (seen.has(key)) continue
    seen.add(key)
    const group = groups.get(row.group)
    if (group) group.push(row)
    else groups.set(row.group, [row])
  }
  return [...groups.values()].flat()
}

interface Answer {
  readonly query: number
  readonly rows: readonly Suggestion[]
  readonly partial: boolean
  readonly crumbs: readonly Crumb[]
}

const NONE: Answer = { query: -1, rows: [], partial: false, crumbs: [] }

export function useMentions(): Mentions {
  const host = useHost()
  const counter = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [answer, setAnswer] = useState<Answer>(NONE)
  const [asked, setAsked] = useState(0)
  useEffect(
    () =>
      listenTo(host, {
        mentions: (signal) => {
          if (signal.query !== counter.current) return
          setAnswer({
            query: signal.query,
            rows: byGroup(signal.results),
            partial: signal.partial,
            crumbs: signal.crumbs,
          })
        },
      }),
    [host],
  )
  useEffect(() => () => clearTimeout(timer.current), [])
  const ask = useCallback(
    (text: string, scope: string | null) => {
      clearTimeout(timer.current)
      counter.current += 1
      const query = counter.current
      setAsked(query)
      timer.current = setTimeout(
        () => host.post({ type: 'mentions', query, text, scope }),
        MENTION_DELAY,
      )
    },
    [host],
  )
  const forget = useCallback(() => setAnswer(NONE), [])
  return {
    rows: answer.rows,
    partial: answer.partial,
    waiting: answer.query < asked,
    fresh: answer.query < 0,
    crumbs: answer.crumbs,
    ask,
    forget,
  }
}
