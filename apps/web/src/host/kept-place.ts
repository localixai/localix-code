/**
 * Where the page's window last stood, for its first frame on the next start: the machine and
 * project its bar named and the side's width, kept as the window is made (`machine-window.ts`)
 * and read before the account has answered, so the window's skeleton names them and stands at
 * the side's width (`@localix-code/ui`'s `WindowSkeleton`). Names alone, nothing of the account;
 * what does not read is no place.
 */
import type { KeptPlace } from '@localix-code/ui'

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
