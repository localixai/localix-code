/**
 * A picture, a film or a sound drawn in a tab: its bytes read through the host (`FilesPort.bytes`,
 * localixd's `files/read`), made a local address of this page alone, and drawn by the browser's own
 * element with its own controls. An svg is drawn as an image, so nothing in it runs or reaches the
 * page. Read again on each change the project tells (`changed`), and drawn anew only when the bytes
 * are others, so a film plays on. What cannot be drawn says why in one quiet line: too large for
 * the read, gone, or a kind this browser does not play.
 */
import { useEffect, useRef, useState } from 'react'

import { EnlargingPicture } from '../controls/picture-view.tsx'
import { sizeOf } from '../home/machine-section.tsx'
import { FileFallback } from './file-fallback.tsx'
import type { FilesPort } from './files-port.ts'
import type { Media, MediaKind } from './media.ts'
import { mediaOf } from './media.ts'

/** What is drawn: a local address of the bytes, or why there is none; null while it reads. */
type Shown = { readonly url: string } | { readonly note: string; readonly gone?: true } | null

const CANNOT: Readonly<Record<MediaKind, string>> = {
  picture: 'This picture cannot be shown here.',
  video: 'This film cannot be played here.',
  sound: 'This sound cannot be played here.',
}

/** The bytes drawn now and the address they are under. */
interface Drawn {
  readonly data: Uint8Array
  readonly url: string
}

const same = (one: Uint8Array, other: Uint8Array): boolean =>
  one.length === other.length && one.every((byte, at) => byte === other[at])

/** The bytes of `path` as a local address while the view lives, read again on `changed`. Bytes
 *  that came the same keep their address: a new one would start a film from its beginning. */
function useBytes(files: FilesPort, path: string, type: string, changed: unknown): Shown {
  const [shown, setShown] = useState<{
    readonly files: FilesPort
    readonly path: string
    readonly shown: Shown
  } | null>(null)
  const drawn = useRef<Drawn | null>(null)
  // The address goes with the file it was made for: another one's, another project's, or none.
  useEffect(
    () => () => {
      if (drawn.current !== null) URL.revokeObjectURL(drawn.current.url)
      drawn.current = null
    },
    [files, path],
  )
  useEffect(() => {
    const show = (next: Shown) => setShown({ files, path, shown: next })
    const read = files.bytes
    if (read === undefined) {
      show({ note: 'This file has no text to show.' })
      return undefined
    }
    let live = true
    void read(path).then((bytes) => {
      if (!live) return
      if ('data' in bytes) {
        const before = drawn.current
        if (before !== null && same(before.data, bytes.data)) return show({ url: before.url })
        const url = URL.createObjectURL(new Blob([bytes.data as BlobPart], { type }))
        drawn.current = { data: bytes.data, url }
        show({ url })
        if (before !== null) URL.revokeObjectURL(before.url)
      } else if ('tooLarge' in bytes) {
        const size = sizeOf(bytes.tooLarge)
        show({ note: `This file is too large to show here (${size}).` })
      } else if ('gone' in bytes) {
        show({ note: 'This file is no longer there.', gone: true })
      } else if ('note' in bytes) show({ note: bytes.note })
    })
    return () => {
      live = false
    }
  }, [files, path, type, changed])
  return shown?.files === files && shown.path === path ? shown.shown : null
}

/** The browser's element for `kind`, drawing `url`; `failed` when it cannot. */
function Played(props: {
  readonly kind: MediaKind
  readonly url: string
  readonly name: string
  readonly failed: () => void
}) {
  const { kind, url, name, failed } = props
  if (kind === 'picture')
    return <EnlargingPicture className="lx-media-picture" src={url} alt={name} onError={failed} />
  if (kind === 'video') {
    return (
      // A film's own controls keep their drags: a phone's sheet does not move under them.
      <video
        className="lx-media-video"
        src={url}
        controls
        playsInline
        aria-label={name}
        onError={failed}
        data-vaul-no-drag=""
      />
    )
  }
  return (
    <audio
      className="lx-media-sound"
      src={url}
      controls
      aria-label={name}
      onError={failed}
      data-vaul-no-drag=""
    />
  )
}

/** Why nothing is drawn: not a kind drawn here, the element could not draw it, or the read's
 * note; null while it is drawn or read. */
function noteOf(media: Media | null, shown: Shown, failed: boolean): string | null {
  if (media === null) return 'This file has no text to show.'
  if (failed) return CANNOT[media.kind]
  return shown !== null && 'note' in shown ? shown.note : null
}

const isGone = (shown: Shown): boolean => shown !== null && 'gone' in shown && shown.gone

export function MediaView(props: {
  readonly files: FilesPort
  readonly path: string
  readonly changed: unknown
}) {
  const { files, path, changed } = props
  const media = mediaOf(path)
  const shown = useBytes(files, path, media?.type ?? 'application/octet-stream', changed)
  const [failed, setFailed] = useState<string | null>(null)
  const name = path.split('/').at(-1) ?? path
  const url = shown !== null && 'url' in shown ? shown.url : null
  const note = noteOf(media, shown, failed !== null && failed === url)
  if (note !== null) {
    return isGone(shown) ? (
      <div className="lx-media" data-kind={media?.kind}>
        <p className="lx-media-note">{note}</p>
      </div>
    ) : (
      <FileFallback files={files} path={path} note={note} />
    )
  }
  return (
    <div className="lx-media" data-kind={media?.kind}>
      {url === null ? (
        <span className="lx-spinner" role="status" aria-label="Loading file" />
      ) : null}
      {url !== null && media !== null ? (
        <Played kind={media.kind} url={url} name={name} failed={() => setFailed(url)} />
      ) : null}
    </div>
  )
}
