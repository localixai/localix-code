/**
 * Where the page's window last stood, for its first frame on the next start: the machine and
 * project its bar named and the side's width, kept as the window is made (`machine-window.ts`)
 * and read before the account has answered, so the window's skeleton names them and stands at
 * the side's width (`@localix-code/ui`'s `WindowSkeleton`). Names alone, nothing of the account;
 * what does not read is no place. And the chat each window of a project showed, kept as it is
 * chosen and opened again as the window is made, so a reload, a second tab or a tab opened
 * again comes back to it where its address names no place (`machine-window.ts`).
 */
import type { Route } from '@localix-code/contracts'
import { sessionId } from '@localix-code/contracts'
import type { Draft, KeptPlace } from '@localix-code/ui'

const KEY = 'localix.web.place'

export interface WindowPlace extends KeptPlace {
  /** The side's width as the person set it; none, its default. */
  readonly side?: number
}

type Keeping = Pick<Storage, 'getItem' | 'setItem'>

/** Keeps where the window stands; a store that refuses keeps nothing. */
export function keepPlace(storage: Keeping, place: WindowPlace): void {
  try {
    storage.setItem(KEY, JSON.stringify(place))
  } catch {
    // Nothing kept: the next first frame draws bars where the names would be.
  }
}

/** Where the window last stood, or null where nothing reads. */
export function keptPlace(storage: Keeping): WindowPlace | null {
  try {
    const kept = JSON.parse(storage.getItem(KEY) ?? 'null') as Record<string, unknown> | null
    if (kept === null || typeof kept['machine'] !== 'string') return null
    const project = typeof kept['project'] === 'string' ? kept['project'] : null
    const side = typeof kept['side'] === 'number' ? { side: kept['side'] } : {}
    return { machine: kept['machine'], project, ...side }
  } catch {
    return null
  }
}

/** Keeps the chat a window of a project shows under its key; a store that refuses keeps none. */
export function keepChat(storage: Keeping, key: string, route: Route): void {
  try {
    storage.setItem(key, JSON.stringify(route))
  } catch {
    // Nothing kept: the next start opens on a new chat.
  }
}

/** The chat kept under `key`; null for none, a new chat, or what does not read. */
export function keptChat(storage: Keeping, key: string): Route | null {
  try {
    const kept = JSON.parse(storage.getItem(key) ?? 'null') as Record<string, unknown> | null
    if (kept?.['kind'] !== 'session' || typeof kept['session'] !== 'string') return null
    const chat = sessionId(kept['session'])
    return chat === null ? null : { kind: 'session', session: chat }
  } catch {
    return null
  }
}

/** Keeps non-empty composer drafts for this project so switching or reloading never drops text. */
export function keepDrafts(
  storage: Keeping,
  key: string,
  drafts: Readonly<Record<string, Draft>>,
): void {
  try {
    storage.setItem(key, JSON.stringify(drafts))
  } catch {
    // Storage quota full or unavailable: ignore gracefully.
  }
}

/** Reads previously saved composer drafts for this project; empty record if missing or invalid. */
export function keptDrafts(storage: Keeping, key: string): Readonly<Record<string, Draft>> {
  try {
    const raw = JSON.parse(storage.getItem(key) ?? 'null') as Record<string, unknown> | null
    if (raw === null || typeof raw !== 'object') return {}
    const out: Record<string, Draft> = {}
    for (const [id, entry] of Object.entries(raw)) {
      if (entry === null || typeof entry !== 'object') continue
      const item = entry as Record<string, unknown>
      if (typeof item['text'] !== 'string' || !Array.isArray(item['parts'])) continue
      out[id] = { text: item['text'], parts: item['parts'] as Draft['parts'] }
    }
    return out
  } catch {
    return {}
  }
}
