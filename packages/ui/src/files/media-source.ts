/**
 * Where a drawn file's address comes from (TERM-174). A picture is read whole (`FilesPort.bytes`,
 * localixd's `files/read`) and made a local address of this page alone. A film or a sound is given to
 * the device's own player to read as it goes, where the page has a way (`lib/media-stream.ts`), so it
 * starts at once and is never held whole; elsewhere it is read whole first (`whole-read.ts`), telling
 * how far. Looked at again on each change the project tells (`changed`), and
 * drawn anew only when the file is another, so a film plays on.
 */
import { useCallback, useEffect, useRef, useState } from 'react'

import { sizeOf } from '../home/machine-section.tsx'
import type { OpenStream, Stream } from '../lib/media-stream.ts'
import { mediaStream } from '../lib/media-stream.ts'
import { stillAs } from './file-stamp.ts'
import type { Bytes, FilesPort } from './files-port.ts'
import type { Media, MediaKind } from './media.ts'
import { wholeRead } from './whole-read.ts'

export type Player = Pick<Stream, 'told' | 'given'>

/** What is drawn: an address, how much of the file is here, or why there is none; null while the
 *  first word of it is waited for. */
export type Shown =
  | { readonly url: string; readonly player?: Player }
  | { readonly share: number }
  | { readonly note: string; readonly gone?: true }
  | null

/** An address of the file as it is now: `same` says whether it still is. */
interface Source {
  readonly url: string
  readonly same: () => Promise<boolean>
  readonly stop: () => void
  /** What the element says to a film played as it comes; absent for one read whole. */
  readonly player?: Player
}

/** The kinds with a time of their own, which a player reads as it goes. */
const PLAYED: Readonly<Record<MediaKind, boolean>> = { picture: false, video: true, sound: true }

const equal = (one: Uint8Array, other: Uint8Array): boolean =>
  one.length === other.length && one.every((byte, at) => byte === other[at])

/** Why `bytes` are none, as the view says it. */
function noteOf(bytes: Exclude<Bytes, { readonly data: Uint8Array }>): Shown {
  if ('tooLarge' in bytes)
    return { note: `This file is too large to show here (${sizeOf(bytes.tooLarge)}).` }
  if ('gone' in bytes) return { note: 'This file is no longer there.', gone: true }
  return 'note' in bytes ? { note: bytes.note } : { note: 'This file has no text to show.' }
}

/** An address of this page alone for what was read whole. */
function held(blob: Blob, same: Source['same']): Source {
  const url = URL.createObjectURL(blob)
  return { url, same, stop: () => URL.revokeObjectURL(url) }
}

/** The file read whole, as an address of this page. */
async function whole(files: FilesPort, path: string, media: Media): Promise<Source | Shown> {
  const { bytes: read } = files
  if (read === undefined) return { note: 'This file has no text to show.' }
  const bytes = await read(path)
  if (!('data' in bytes)) return noteOf(bytes)
  const { data } = bytes
  let { stamp } = bytes
  return held(new Blob([data as BlobPart], { type: media.type }), async () => {
    if (await stillAs(files, path, stamp)) return true
    const now = await read(path)
    if (!('data' in now) || !equal(now.data, data)) return false
    // Written again with the same bytes: its new stamp is the one to ask by. Another's is never
    // taken: this answer may be let go of for a later change's, which must find the file changed.
    stamp = now.stamp
    return true
  })
}

/** What a source is made with: told how far a whole read is, that the file is another now, and what
 *  ends the read should the view go before it is done. */
interface Making {
  readonly told: (share: number) => void
  readonly changed: () => void
  readonly ends: (stop: () => void) => void
}

/** A film or a sound: played as it comes, or read whole first where this page has no such way. */
async function played(
  files: FilesPort,
  path: string,
  media: Media,
  making: Making,
): Promise<Source | Shown> {
  const { read } = files
  if (read === undefined) return whole(files, path, media)
  const open = mediaStream()
  const reads: Parameters<OpenStream>[0] = (span, heard) => read(path, span, heard)
  // A way that fails (the port could not be listened on) leaves the read whole.
  const stream = await open?.(reads, media.type, making.changed).catch(() => null)
  if (stream) {
    const { url, stamp, told, given, stop } = stream
    return { url, stop, player: { told, given }, same: () => stillAs(files, path, stamp) }
  }
  const reading = wholeRead(reads, media.type, making.told)
  making.ends(reading.stop)
  const got = await reading.done
  if ('blob' in got) return held(got.blob, () => stillAs(files, path, got.stamp))
  if ('changed' in got) {
    making.changed()
    return null
  }
  return noteOf(got)
}

const isSource = (at: Source | Shown): at is Source => at !== null && 'same' in at

/** What `path` is drawn from while the view lives, and how to open it anew (its player failed). */
export function useMedia(
  files: FilesPort,
  path: string,
  media: Media | null,
  changed: unknown,
): readonly [Shown, () => void] {
  const [drawn, setDrawn] = useState<{
    readonly files: FilesPort
    readonly path: string
    readonly at: Source | Shown
  } | null>(null)
  const [version, renew] = useState(0)
  useEffect(() => {
    if (media === null) return undefined
    let live = true
    let stop = () => undefined as void
    const show = (at: Source | Shown) => {
      if (live) setDrawn({ files, path, at })
    }
    const start = async () => {
      const got = await (PLAYED[media.kind]
        ? played(files, path, media, {
            told: (share) => show({ share }),
            changed: () => live && renew((count) => count + 1),
            ends: (end) => (live ? (stop = end) : end()),
          })
        : whole(files, path, media))
      if (isSource(got)) {
        if (!live) return got.stop()
        stop = got.stop
      }
      return show(got)
    }
    void start()
    return () => {
      live = false
      stop()
    }
  }, [files, path, media, version])
  const now = drawn?.files === files && drawn.path === path ? drawn.at : null
  // The project changed: the file is read anew where it is another, or did not come before.
  const latest = useRef(now)
  latest.current = now
  useEffect(() => {
    let live = true
    const again = () => {
      if (live) renew((count) => count + 1)
    }
    const at = latest.current
    if (isSource(at)) at.same().then((same) => (same ? undefined : again()), again)
    else if (at !== null && 'note' in at) again()
    return () => {
      live = false
    }
  }, [changed])
  return [now, useCallback(() => renew((count) => count + 1), [])]
}
