/**
 * What a right-click asks the chat beside a tab. Chrome's menu on a page offers to ask about the
 * selection or the page; the service worker opens the panel in the click's turn (Chrome opens a
 * side panel only in answer to the person) and leaves what goes into the draft under the tab's
 * key in the session's storage, where the panel, open already or just opening, reads it once.
 * Session storage lives in memory and is gone when Chrome quits.
 */
import type { DraftPart } from '@localix-code/contracts'

/** The menu's items, by id. */
export const MENU = { selection: 'ask-selection', page: 'ask-page' } as const

/** The most of a selection one ask quotes. */
const MAX_QUOTE = 20_000

/** What waits for the panel of one tab. */
export interface Ask {
  readonly parts: readonly DraftPart[]
  /** When it was asked, so the panel takes each ask once. */
  readonly at: number
}

export const askKey = (tab: number): string => `ask:${tab}`

/** The draft's parts for a click on `item`; null for an item that is not this extension's. */
export function askParts(item: string | number, selection: string): DraftPart[] | null {
  if (item === MENU.page) return []
  if (item !== MENU.selection) return null
  const text = selection.trim().slice(0, MAX_QUOTE)
  if (text === '') return []
  const quoted = text
    .split('\n')
    .map((line) => `> ${line.trimEnd()}`)
    .join('\n')
  return [{ kind: 'text', text: `${quoted}\n\n` }]
}

export function isAsk(value: unknown): value is Ask {
  if (typeof value !== 'object' || value === null) return false
  const { parts, at } = value as Record<string, unknown>
  return Array.isArray(parts) && typeof at === 'number'
}
