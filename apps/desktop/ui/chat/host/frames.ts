//! The window's frames about the link, as the shared core hears them. The window starts
//! `localixd acp` for the tab and pipes it (`acp/pipe.rs`); its frames say how that goes:
//! `begun` a link that began (the core's `spawned`, then the SDK's `connect` over the pipe, which
//! feeds `connected` or `refused`), `recv` and `batch` its messages, `closed` its end (`exited`,
//! once everything before it was delivered), `installing` the step of putting localixd in place,
//! `failed` a link that could not begin (`missing` when localixd could not be installed). The tab
//! numbers its links in the order they began: what an older one says late is dropped.
import type { HostEvent } from '@localix-code/core'
import type { Transport } from '@localix-ai/localixd-sdk'
import type { Begun } from '../link'
import { isBegun, linkFrame, pipe, type Pipe } from '../link'

/** What the frames need: where the core's events go, the link to open over each pipe, how a
 *  message goes out to the window, and what the tab hears of a link's start and setup. */
export interface FrameDeps {
  readonly feed: (event: HostEvent) => void
  readonly open: (transport: Transport) => Promise<void>
  readonly wire: (text: string) => void
  readonly began: (begun: Begun) => void
  readonly setup: (step: string | null) => void
}

export interface Frames {
  /** One frame of the window's, `A(name, data, link)`; false when it is not the link's. */
  readonly frame: (name: string, data: unknown, from?: number) => boolean
  /** Whether a link is up: one began and has not ended. */
  readonly alive: () => boolean
}

const LINK_FRAMES = new Set(['begun', 'recv', 'batch', 'closed', 'installing', 'failed'])

export function linkFrames(deps: FrameDeps): Frames {
  let line: Pipe | null = null
  let opened: Promise<void> = Promise.resolve()
  let newest = -1
  // The link's end reaches the core once, after the SDK handed over all that came before it.
  const ended = (event: HostEvent) => {
    const open = line
    line = null
    open?.end('localixd stopped')
    void opened.catch(() => {}).then(() => deps.feed(event))
  }
  const begin = (begun: Begun) => {
    line?.end('the link began again')
    line = pipe(deps.wire)
    deps.setup(null)
    deps.began(begun)
    deps.feed({ kind: 'spawned' })
    opened = deps.open(line.transport)
  }
  const handle = (name: string, data: unknown) => {
    const told = linkFrame(data)
    if (name === 'begun' && isBegun(data)) begin(data)
    else if (name === 'recv') line?.receive(data)
    else if (name === 'batch') for (const value of Array.isArray(data) ? data : []) line?.receive(value)
    else if (name === 'closed') ended({ kind: 'exited', code: told.crashed ? 1 : 0, signal: null, stderr: '' })
    else if (name === 'installing') deps.setup(told.version ? `Installing localixd ${told.version}…` : 'Installing localixd…')
    else if (name === 'failed') {
      deps.setup(null)
      ended(told.missing ? { kind: 'missing', searched: [] } : { kind: 'exited', code: 1, signal: null, stderr: told.why })
    }
  }
  return {
    frame(name, data, from) {
      if (!LINK_FRAMES.has(name)) return false
      if (from !== undefined) {
        if (from < newest) return true
        newest = from
      }
      handle(name, data)
      return true
    },
    alive: () => line !== null,
  }
}
