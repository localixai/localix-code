/**
 * Where a drawn file's address comes from (TERM-174). A picture is read whole (`FilesPort.bytes`,
 * localixd's `files/read`) and made a local address of this page alone. A film or a sound is given to
 * the device's own player to read by parts, where the host has a way (`lib/media-stream.ts`), so it
 * starts at once and is never held whole; elsewhere it is read whole first, by parts past the
 * read's limit, telling how far. Looked at again on each change the project tells (`changed`), and
 * drawn anew only when the file is another, so a film plays on.
 */
import { useEffect, useRef, useState } from 'react'

import { sizeOf } from '../home/machine-section.tsx'
import { mediaStream } from '../lib/media-stream.ts'
import type { Bytes, FilesPort } from './files-port.ts'
import type { Media, MediaKind } from './media.ts'

/** What is drawn: an address, how much of the file is here, or why there is none; null while the
 *  first word of it is waited for. */
export type Shown =
  | { readonly url: string }
  | { readonly share: number }
  | { readonly note: string; readonly gone?: true }
  | null

/** An address of the file as it is now: `same` says whether it still is. */
interface Source {
  readonly url: string
  readonly same: () => Promise<boolean>
  readonly stop: () => void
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

/** The file read whole, as an address of this page. */
async function whole(
  files: FilesPort,
  path: string,
  media: Media,
  told: (share: number) => void,
): Promise<Source | Shown> {
  const { bytes: read, download } = files
  if (read === undefined) return { note: 'This file has no text to show.' }
  const played = PLAYED[media.kind]
  const onProgress = (done: number, total: number) => told(total === 0 ? 0 : done / total)
  const bytes = await (played && download ? download(path, { onProgress }) : read(path))
  if (!('data' in bytes)) return noteOf(bytes)
  const { data } = bytes
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type: media.type }))
  return {
    url,
    // One past the read's limit is not read whole again on every change of the project.
    same: async () => {
      const now = await read(path)
      return 'data' in now
        ? equal(now.data, data)
        : 'tooLarge' in now && now.tooLarge === data.length
    },
    stop: () => URL.revokeObjectURL(url),
  }
}

/** The file played as it comes; null where this device or this host has no way. */
async function streamed(files: FilesPort, path: string, media: Media): Promise<Source | null> {
  const [open, slice] = [mediaStream(), files.slice]
  if (!PLAYED[media.kind] || open === null || slice === undefined) return null
  const { size, modified } = await slice(path, 0, 1)
  const { url, stop } = await open(
    (offset, length) => slice(path, offset, length),
    media.type,
    size,
  )
  const same = async () => {
    const now = await slice(path, 0, 1)
    return now.size === size && now.modified === modified
  }
  return { url, same, stop }
}

const isSource = (at: Source | Shown): at is Source => at !== null && 'same' in at

/** What `path` is drawn from while the view lives. */
export function useMedia(
  files: FilesPort,
  path: string,
  media: Media | null,
  changed: unknown,
): Shown {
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
      // A way that fails (the port could not be listened on) leaves the read whole.
      const got =
        (await streamed(files, path, media).catch(() => null)) ??
        (await whole(files, path, media, (share) => show({ share })))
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
  return now
}
