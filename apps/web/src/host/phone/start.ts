/**
 * What a start on this phone has been told (TERM-182): the agent chosen and the server being made for
 * it, kept in the page's storage until its chat opens, so the app closed in the middle comes back to
 * the same place.
 */
import type { HarnessId } from '@localix-code/contracts'
import { harnessId } from '@localix-code/contracts'

import { obj, str } from '../read.ts'

/** The start under way: its server, null before it is made, and the agent chosen, null to choose. */
export interface Start {
  readonly server: string | null
  readonly agent: HarnessId | null
}

const KEY = 'localix.start'

type Kept = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

/** The start the app was closed in the middle of; null for none. */
export function keptStart(storage: Kept): Start | null {
  try {
    const kept = obj(JSON.parse(storage.getItem(KEY) ?? 'null'))
    if (kept === null) return null
    return { server: str(kept['server']), agent: harnessId(str(kept['agent']) ?? '') }
  } catch {
    // Not what was written here, or a page with no storage: begun anew.
    return null
  }
}

export function keepStart(storage: Kept, start: Start | null): void {
  try {
    if (start === null) storage.removeItem(KEY)
    else storage.setItem(KEY, JSON.stringify(start))
  } catch {
    // A page with no storage: the start lives as long as the page does.
  }
}
