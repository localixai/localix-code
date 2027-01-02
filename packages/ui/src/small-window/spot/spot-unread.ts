/**
 * What has come from the sessions of this computer while the person was in another app, for the shelf at the screen's edge (`spot-shelf.tsx`): the
 * answers nobody has read, and the session something has just come of. A session is seen at work first: of one that was over as the page began nothing is
 * told. Back in Localix Code they have its own list for that, and here nothing is unread any more.
 */
import type { SessionRow, TurnState, ViewState } from '@localix-code/contracts'

import { BUSY } from '../../lib/session-facts.ts'
import { NEWS_MS } from '../../shelf/shelf-stage.ts'

export interface Unread {
  readonly unread: ReadonlySet<string>
  /** A new one each time something comes. */
  readonly came: { readonly id: string; readonly asks: boolean; readonly at: number } | null
}

export const ALL_READ: Unread = { unread: new Set(), came: null }

const ASKS: { readonly [T in TurnState]: boolean } = { idle: false, running: false, waiting: true }

export class SpotUnread {
  private readonly was = new Map<string, TurnState>()
  private rows: readonly SessionRow[] = []
  now = ALL_READ

  /** The list as it is told now; `at`: the session the person has before them, which is read as it comes. True where anything changed. */
  hears(rows: readonly SessionRow[], at: string | null): boolean {
    if (rows === this.rows) return false
    this.rows = rows
    const before = this.now
    for (const { id, turn } of rows) {
      const was = this.was.get(id)
      this.was.set(id, turn)
      if (was === undefined || was === turn || id === at) continue
      if (ASKS[turn]) this.put(id, this.now.unread.has(id), true, true)
      else this.put(id, !BUSY[turn], !BUSY[turn])
    }
    return this.now !== before
  }

  /** The session whose question looks out at the edge now; null, none does. */
  asking({ sessions, settings }: Pick<ViewState, 'sessions' | 'settings'>): string | null {
    const { came } = this.now
    if (came === null || !came.asks || settings.notifications === 'off') return null
    const isSeen = Date.now() - came.at < NEWS_MS.asks
    return isSeen && sessions.some(({ id, turn }) => id === came.id && ASKS[turn]) ? came.id : null
  }

  /** They have gone to it. */
  reads(id: string | null): void {
    if (id !== null && this.now.unread.has(id)) this.put(id, false, false)
  }

  /** What came last has been seen, or a chat is open by now: it looks out once. */
  passes(): void {
    if (this.now.came !== null) this.now = { ...this.now, came: null }
  }

  /** They are in Localix Code. */
  readsAll(): void {
    this.now = ALL_READ
  }

  private put(id: string, isUnread: boolean, comes: boolean, asks = false): void {
    const unread = new Set(this.now.unread)
    if (isUnread) unread.add(id)
    else unread.delete(id)
    this.now = { unread, came: comes ? { id, asks, at: Date.now() } : this.now.came }
  }
}
