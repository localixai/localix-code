/**
 * A computer a film is read from in a test: each read sends what is let on its way (a window past what
 * was taken) a chunk at a time, and what was asked and sent is counted. A byte says where it is.
 */
import type { FileHeard, FileReading, FileSpan } from '@localix-code/contracts'

const WINDOW = 256 * 1024
const CHUNK = 16 * 1024

const byteAt = (at: number): number => (at + (at >> 8) + (at >> 16)) & 255

interface Under {
  readonly span: FileSpan
  readonly heard: FileHeard
  at: number
  taken: number
  over: boolean
  told: boolean
}

export function filmComputer(size: number) {
  const file = { size, modified: 1 }
  const under: Under[] = []
  const said = { reads: [] as FileSpan[], bytes: 0 }
  const live = () => under.filter((each) => !each.over)
  const read = (span: FileSpan, heard: FileHeard): FileReading => {
    said.reads.push(span)
    const one: Under = { span, heard, at: span.from, taken: span.from, over: false, told: false }
    under.push(one)
    return {
      took: (upTo) => (one.taken = Math.max(one.taken, upTo)),
      reach: () => WINDOW,
      close: () => (one.over = true),
    }
  }
  /** One chunk of each read that may send one; false when none may. */
  const turn = (): boolean => {
    let went = false
    for (const one of live()) {
      const end = Math.min(file.size, one.span.to ?? Infinity)
      if (!one.told) {
        one.told = true
        one.heard.opened({ ...file })
        went = true
      }
      const bytes = Math.min(CHUNK, end - one.at, one.taken + WINDOW - one.at)
      if (one.over) continue
      if (bytes > 0) {
        const from = one.at
        one.at += bytes
        said.bytes += bytes
        went = true
        one.heard.bytes(Uint8Array.from({ length: bytes }, (_, at) => byteAt(from + at)))
      }
      if (one.at >= end && !one.over) {
        one.over = true
        one.heard.ended({ whole: true })
      }
    }
    return went
  }
  return {
    read,
    said,
    file,
    live,
    /** The connection goes: every read is cut. */
    cut: () => {
      for (const one of live()) {
        one.over = true
        one.heard.ended({ cut: true })
      }
    },
    /** Lets time go until nothing more comes, or `done`. */
    run: async (done: () => boolean = () => false) => {
      for (let quiet = 0; quiet < 3 && !done();) {
        quiet = turn() ? 0 : quiet + 1
        for (let turns = 0; turns < 8; turns += 1) await Promise.resolve()
      }
    },
  }
}

/** A player's ask over `from`..`to` that takes `most` bytes as they come, checked as they do. */
export function taking(
  ask: { readonly next: (most: number) => Promise<Uint8Array | null>; readonly close: () => void },
  from: number,
  most: number,
) {
  const got = { bytes: 0, wrong: 0, over: false, failed: '' }
  const go = async () => {
    while (got.bytes < most && !got.over) {
      const some = await ask.next(64 * 1024)
      if (some === null) break
      if (some[0] !== byteAt(from + got.bytes)) got.wrong += 1
      got.bytes += some.length
    }
  }
  const all = go().catch((error: unknown) => (got.failed = String(error)))
  return {
    got,
    all,
    close: () => {
      got.over = true
      ask.close()
    },
  }
}
