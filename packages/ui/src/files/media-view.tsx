/**
 * A picture, a film or a sound drawn in a tab by the browser's own element with its own controls. A
 * film and a sound play as they come (`media-player.tsx`) where the page can, else once they are read
 * whole, with how far that is (`media-source.ts`). An svg is drawn as an image, so nothing in it runs or reaches the
 * page. What cannot be drawn says why in one quiet line: too large for the read, gone, or a kind
 * this browser does not play.
 */
import { useState } from 'react'

import { EnlargingPicture } from '../controls/picture-view.tsx'
import { FileFallback } from './file-fallback.tsx'
import type { FilesPort } from './files-port.ts'
import type { Media, MediaKind } from './media.ts'
import { mediaOf } from './media.ts'
import { Player } from './media-player.tsx'
import type { Player as PlayerWords, Shown } from './media-source.ts'
import { useMedia } from './media-source.ts'
import { ProgressBar } from '../controls/progress-bar.tsx'

const CANNOT: Readonly<Record<MediaKind, string>> = {
  picture: 'This picture cannot be shown here.',
  video: 'This film cannot be played here.',
  sound: 'This sound cannot be played here.',
}

/** The browser's element for `kind`, drawing `url`; `failed` when it cannot, `again` to have a
 *  film opened anew. */
function Played(props: {
  readonly kind: MediaKind
  readonly url: string
  readonly name: string
  readonly player: PlayerWords | null
  readonly failed: () => void
  readonly again: () => void
}) {
  const { kind, url, name, failed } = props
  if (kind === 'picture')
    return <EnlargingPicture className="lx-media-picture" src={url} alt={name} onError={failed} />
  return <Player {...props} kind={kind} />
}

/** Why nothing is drawn: not a kind drawn here, the element could not draw it, or the read's
 * note; null while it is drawn or read. */
function noteOf(media: Media | null, shown: Shown, failed: boolean): string | null {
  if (media === null) return 'This file has no text to show.'
  if (failed) return CANNOT[media.kind]
  return shown !== null && 'note' in shown ? shown.note : null
}

/** The address that is drawn, once there is one. */
const drawnOf = (shown: Shown) => (shown !== null && 'url' in shown ? shown : null)

const isGone = (shown: Shown): boolean => shown !== null && 'gone' in shown && shown.gone

/** What stands in for a file on its way: how much of it is here, once that is known. */
function Coming({ shown, name }: { readonly shown: Shown; readonly name: string }) {
  if (shown === null || !('share' in shown))
    return <span className="lx-spinner" role="status" aria-label="Loading file" />
  return (
    <div className="lx-media-coming">
      <ProgressBar share={shown.share} label={`Loading ${name}`} />
    </div>
  )
}

export function MediaView(props: {
  readonly files: FilesPort
  readonly path: string
  readonly changed: unknown
}) {
  const { files, path, changed } = props
  const media = mediaOf(path)
  const [shown, again] = useMedia(files, path, media, changed)
  const [failed, setFailed] = useState<string | null>(null)
  const name = path.split('/').at(-1) ?? path
  const drawn = drawnOf(shown)
  const url = drawn?.url ?? null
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
      {url === null ? <Coming shown={shown} name={name} /> : null}
      {url !== null && media !== null ? (
        <Played
          kind={media.kind}
          url={url}
          name={name}
          player={drawn?.player ?? null}
          failed={() => setFailed(url)}
          again={again}
        />
      ) : null}
    </div>
  )
}
