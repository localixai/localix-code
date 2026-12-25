/**
 * The reads of files as they go of one client of the computer (TERM-174), each by the best way its
 * connection has: a byte stream beside the chat's messages (`by-stream.ts`), or slices among them
 * (`by-slices.ts`) where there are no streams, the computer serves no `files`, or its owner is to be
 * asked first, which only a message can. Whoever reads does not know which. Reads of one connection
 * share its pace (`link.ts`), and a new connection starts one anew; a read asked for while there is
 * no connection waits for the next, and one whose connection went says so (`cut`).
 */
import type { FileHeard, FileReading, FileSpan, Stamp } from '@localix-code/contracts'
import type { RpcError } from '@localix-ai/localixd-sdk'

import type { Request } from '../daemon-files.ts'
import { bySlices, sliceOf } from './by-slices.ts'
import type { FileTarget } from './by-stream.ts'
import { byStream } from './by-stream.ts'
import type { StreamLink, StreamSource } from './link.ts'
import { FileLink } from './link.ts'
import { Pace } from './pace.ts'

export class FileReads {
  /** The connections with byte streams, each by its own; the one without. */
  private readonly links = new WeakMap<StreamLink, FileLink>()
  private plain: FileLink
  /** Slices found no connection: those asked for next wait for one. */
  private down = false
  private readonly waiting = new Set<() => void>()

  constructor(
    private readonly request: Request,
    private readonly source: StreamSource | null,
    /** Hears each connection of `request`. */
    connected: (listener: () => void) => unknown = () => undefined,
    private readonly clock?: () => number,
  ) {
    this.plain = new FileLink(null, new Pace(clock))
    connected(() => {
      this.plain = new FileLink(null, new Pace(clock))
      this.down = false
      this.waiting.forEach((go) => go())
    })
  }

  /** `target`'s size and when it last changed; rejects with the computer's refusal. */
  async stamp(target: FileTarget): Promise<Stamp> {
    const { size, modified } = await sliceOf(this.request, target, 0, 1)
    return { size, modified }
  }

  /** Reads `span` of `target`; `why` puts a refusal in words for the person. */
  read(
    { target, span }: { readonly target: FileTarget; readonly span: FileSpan },
    heard: FileHeard,
    why: (error: RpcError) => string,
  ): FileReading {
    const asked = { target, span }
    let now: FileReading | null = null
    let taken: number | null = null
    let wait: (() => void) | null = null
    const go = (reading: FileReading): void => {
      now = reading
      if (taken !== null) reading.took(taken)
    }
    const sliced = (link: () => FileLink): void => {
      wait = this.whenUp(() => {
        const ended: FileHeard['ended'] = (end) => {
          this.down ||= 'cut' in end
          heard.ended(end)
        }
        go(bySlices({ link: link(), request: this.request }, asked, { ...heard, ended }, why))
      })
    }
    if (this.source === null) sliced(() => this.plain)
    else {
      wait = this.source.standing((streams) => {
        const link = this.linkOf(streams)
        if (link.filesless) return sliced(() => link)
        const refused = (code: number): void => {
          link.filesless ||= code === 404
          sliced(() => link)
        }
        return go(byStream({ streams, pace: link.pace }, asked, heard, refused))
      })
    }
    return {
      took: (upTo) => {
        taken = Math.max(taken ?? 0, upTo)
        now?.took(upTo)
      },
      reach: () => now?.reach() ?? 0,
      close: () => {
        wait?.()
        now?.close()
      },
    }
  }

  /** Runs `go` now, or once there is a connection where the last was found gone. */
  private whenUp(go: () => void): () => void {
    if (!this.down) {
      go()
      return () => undefined
    }
    const up = (): void => {
      this.waiting.delete(up)
      go()
    }
    this.waiting.add(up)
    return () => void this.waiting.delete(up)
  }

  private linkOf(streams: StreamLink): FileLink {
    const link = this.links.get(streams) ?? new FileLink(streams, new Pace(this.clock))
    this.links.set(streams, link)
    return link
  }
}
