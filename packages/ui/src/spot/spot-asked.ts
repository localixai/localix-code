/**
 * The questions that come to the window over other apps from chats that are in none: any chat of this
 * computer that waits for the person asks here too, while Localix Code's own window is not in front (then
 * there is no small window). Notices that are turned off, and a window that was put away, keep them out of
 * here. What the person has folded away waits behind its picture (`SpotLater`), and is not put again.
 */
import type { SessionRow, TurnState, ViewState } from '@localix-code/contracts'
import { useEffect, useRef } from 'react'

import { useHost } from '../host.tsx'
import type { SpotState } from './spot-state.ts'

const WAITS: { readonly [T in TurnState]: boolean } = { idle: false, running: false, waiting: true }

/** The question that stands in that chat, told from the next one though it says the same; null, there is
 *  none, or it is not known here yet. */
export function askIn({ open }: Pick<ViewState, 'open'>, id: string): unknown {
  const chat = Object.values(open).find((each) => each.id === id)
  const first = chat?.asks?.[0]
  return first === undefined ? null : `${id} ${first.id}`
}

/** The chats that wait for the person, but for the window's own and those of the stack. */
export function othersAsking(
  { sessions, settings }: Pick<ViewState, 'sessions' | 'settings'>,
  { works, session, away }: Pick<SpotState, 'works' | 'session' | 'away'>,
): readonly SessionRow[] {
  if (away || settings.notifications === 'off') return []
  const here = new Set<string | null>([session, ...works.map((work) => work.session)])
  return sessions.filter(({ id, turn }) => !here.has(id) && WAITS[turn])
}

/** The chats this window has before the person: what one of them asks or ends with is said here. */
export function chatsShown(
  view: Pick<ViewState, 'sessions' | 'settings' | 'open'>,
  state: Pick<SpotState, 'works' | 'session' | 'away' | 'stage' | 'unread'>,
): readonly string[] {
  if (state.away) return []
  const own = state.stage === 'open' && state.session !== null ? [state.session] : []
  const asking = othersAsking(view, state).filter(({ id }) => askIn(view, id) !== null)
  const works = state.works.map(({ session }) => session)
  // Folded, each answer looks out at the screen's edge, and stays there until it is read.
  const unread = view.settings.notifications === 'off' ? [] : state.unread
  return [...new Set([...own, ...works, ...asking.map(({ id }) => id), ...unread])]
}

/** Has each of them here with its question, asked for once for as long as it waits. */
export function useAsked(rows: readonly SessionRow[], { open }: Pick<ViewState, 'open'>): void {
  const host = useHost()
  const asked = useRef<ReadonlySet<string>>(new Set())
  useEffect(() => {
    for (const { id, cwd } of rows)
      if (!asked.current.has(id) && open[id] === undefined)
        host.post({ type: 'session.open', id, cwd })
    asked.current = new Set(rows.map(({ id }) => id))
  }, [host, rows, open])
}

/** The questions the person has folded away, to come back to. */
export class SpotLater {
  private all: readonly unknown[] = []
  private readonly watchers = new Set<() => void>()

  readonly now = (): readonly unknown[] => this.all

  readonly subscribe = (watcher: () => void): (() => void) => {
    this.watchers.add(watcher)
    return () => void this.watchers.delete(watcher)
  }

  readonly put = (ask: unknown): void => this.set([...this.all, ask])

  readonly takes = (ask: unknown): void => this.set(this.all.filter((each) => each !== ask))

  private set(all: readonly unknown[]): void {
    this.all = all
    for (const watcher of this.watchers) watcher()
  }
}
