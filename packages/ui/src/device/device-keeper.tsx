/**
 * The window's live screens kept in step with its documents: a device's screen is opened as its tab
 * first shows and is kept, out of sight and costing nothing, while some work session has the tab, so
 * coming back shows its last picture at once; it goes with the last one. One keeper per window,
 * beside the web pages' (`web/page-keeper.tsx`).
 */
import { useEffect } from 'react'

import type { DocsStore } from '../workspace/docs-store.ts'
import { deviceOf } from '../workspace/docs.ts'
import type { DevicesPort, LiveScreen } from './devices-port.ts'
import { useDevicesPort } from './devices-port.ts'

const kept = new WeakMap<DevicesPort, Map<string, LiveScreen>>()

const screensOf = (port: DevicesPort): Map<string, LiveScreen> => {
  const screens = kept.get(port) ?? new Map<string, LiveScreen>()
  kept.set(port, screens)
  return screens
}

/** The screen of device `id`, opened the first time it is asked for. */
export function screenOf(port: DevicesPort, id: string): LiveScreen {
  const screens = screensOf(port)
  const screen = screens.get(id) ?? port.screen(id)
  screens.set(id, screen)
  return screen
}

/** Ends the screens whose devices `live` does not have. */
function endOthers(port: DevicesPort, live: ReadonlySet<string>): void {
  const screens = screensOf(port)
  for (const [id, screen] of screens) {
    if (live.has(id)) continue
    screens.delete(id)
    screen.close()
  }
}

const liveDevices = (docs: DocsStore): ReadonlySet<string> =>
  new Set(
    docs
      .every()
      .flatMap((work) => work.docs.map((doc) => deviceOf(doc)))
      .filter((id) => id !== null),
  )

export function DeviceKeeper({ docs }: { readonly docs: DocsStore }) {
  const port = useDevicesPort()
  useEffect(() => {
    if (port === null) return undefined
    const stop = docs.subscribe(() => endOthers(port, liveDevices(docs)))
    return () => {
      stop()
      endOthers(port, new Set())
    }
  }, [port, docs])
  return null
}
