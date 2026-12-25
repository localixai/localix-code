/**
 * A tab's history for the window's router (`workspace/window-router.ts`): its entries with their
 * addresses and states, the one stood on, and what was asked of it; Back and Forward arrive as the
 * page's `popstate` would.
 */
import type { RoutePort } from '../../src/workspace/window-router.ts'

export interface Entry {
  address: string
  state: unknown
}

export function standInTab(entries: Entry[] = [{ address: '', state: null }], start?: number) {
  let at = start ?? entries.length - 1
  const asked: string[] = []
  const heard = new Set<(event: Event) => void>()
  const port: RoutePort = {
    read: () => entries[at]?.address ?? '',
    state: () => entries[at]?.state ?? null,
    push: (address, state) => {
      asked.push('push')
      entries.splice(at + 1, entries.length, { address, state })
      at += 1
    },
    replace: (address, state) => {
      entries[at] = { address, state }
    },
    back: () => asked.push('back'),
    reload: () => asked.push('reload'),
    listen: (call) => (heard.add(call), () => heard.delete(call)),
  }
  /** Back or Forward arrives `by` entries away. */
  const arrive = (by: number) => {
    at += by
    for (const call of heard) call(new Event('popstate'))
  }
  return {
    port,
    asked,
    arrive,
    entries,
    at: () => at,
    addresses: () => entries.map((e) => e.address),
  }
}
