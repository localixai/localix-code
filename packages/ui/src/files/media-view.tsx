/**
 * A picture, a film or a sound drawn in a tab by the browser's own element with its own controls. A
 * film and a sound play as they come where the device can, else once they are read whole, with how
 * far that is (`media-source.ts`). An svg is drawn as an image, so nothing in it runs or reaches the
 * page. What cannot be drawn says why in one quiet line: too large for the read, gone, or a kind
 * this browser does not play.
 */
import { useState } from 'react'

import { EnlargingPicture } from '../controls/picture-view.tsx'
import { FileFallback } from './file-fallback.tsx'
import type { FilesPort } from './files-port.ts'
import type { Media, MediaKind } from './media.ts'
import { mediaOf } from './media.ts'
import type { Shown } from './media-source.ts'
import { useMedia } from './media-source.ts'
import { ProgressBar } from '../controls/progress-bar.tsx'

const CANNOT: Readonly<Record<MediaKind, string>> = {
  picture: 'This picture cannot be shown here.',
  video: 'This film cannot be played here.',
  sound: 'This sound cannot be played here.',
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
        // From just past its start: a phone's player then draws the first frame, not a black field.
        src={`${url}#t=0.001`}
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
  const shown = useMedia(files, path, media, changed)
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
        shown !== null && 'share' in shown ? (
          <div className="lx-media-coming">
            <ProgressBar share={shown.share} label={`Loading ${name}`} />
          </div>
        ) : (
          <span className="lx-spinner" role="status" aria-label="Loading file" />
        )
      ) : null}
      {url !== null && media !== null ? (
        <Played kind={media.kind} url={url} name={name} failed={() => setFailed(url)} />
      ) : null}
    </div>
  )
}
