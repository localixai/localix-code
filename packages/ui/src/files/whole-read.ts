/**
 * A film or a sound read whole (TERM-174), where this page has no way to play it as it comes: by the
 * read every film has, telling how far it is, one cut on the way going on where it was. At most 128 MB,
 * since the page holds all of it.
 */
import type { FileReading, FileSpan, FileHeard, Stamp } from '@localix-code/contracts'

/** The most read whole, bytes. */
const MOST = 128 * 1024 * 1024
/** How often it may be cut one after another with nothing come before it is given up. */
const BARREN = 5

export type Whole =
  | { readonly blob: Blob; readonly stamp: Stamp }
  | { readonly tooLarge: number }
  | { readonly note: string }
  /** It changed as it was read. */
  | { readonly changed: true }

export function wholeRead(
  read: (span: FileSpan, heard: FileHeard) => FileReading,
  type: string,
  told: (share: number) => void,
): { readonly done: Promise<Whole>; readonly stop: () => void } {
  const parts: BlobPart[] = []
  let [at, barren, over] = [0, 0, false]
  let stamp: Stamp | null = null
  let reading: FileReading | null = null
  const { promise: done, resolve: tell } = Promise.withResolvers<Whole>()
  const end = (whole: Whole): void => {
    over = true
    reading?.close()
    tell(whole)
  }
  const go = (): void => {
    const from = at
    let live = true
    const coming = read(
      { from },
      {
        opened: (now) => {
          if (over) return
          if (stamp !== null && (stamp.size !== now.size || stamp.modified !== now.modified))
            return end({ changed: true })
          stamp = now
          return now.size > MOST ? end({ tooLarge: now.size }) : undefined
        },
        bytes: (bytes) => {
          if (over || stamp === null) return
          parts.push(bytes as BlobPart)
          at += bytes.length
          told(at / Math.max(1, stamp.size))
          reading?.took(at)
        },
        ended: (why) => {
          live = false
          reading = null
          if (over) return undefined
          if ('note' in why) return end({ note: why.note })
          if ('changed' in why) return end({ changed: true })
          if ('whole' in why && stamp !== null)
            return end({ blob: new Blob(parts, { type }), stamp })
          barren = at > from ? 0 : barren + 1
          return barren < BARREN ? go() : end({ note: 'This file could not be read.' })
        },
      },
    )
    if (!live) return
    reading = coming
    if (over) coming.close()
    else coming.took(at)
  }
  go()
  return {
    done,
    stop: () => {
      over = true
      reading?.close()
    },
  }
}
