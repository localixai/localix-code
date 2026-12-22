/**
 * A file on its way into the message: its chip stands in the row from the moment it is picked,
 * with the picture or the video's first frame it will keep, and a ring over it that fills as the
 * computer takes the file (turning until the first of it has gone). Its × takes the file back.
 */
import type { Attaching } from '@localix-code/contracts'
import type { FC } from 'react'

import { Codicon, Icon } from '../icons/icon.tsx'
import { RefGlyph } from './ref-glyph.tsx'

const SIZE = 24
const RADIUS = 10
const LENGTH = 2 * Math.PI * RADIUS

function Ring({ sent }: { readonly sent: number }) {
  const middle = SIZE / 2
  // Until it has begun a short arc turns: nothing is known yet but that it goes.
  const shown = sent === 0 ? 0.2 : sent
  return (
    <svg
      className="lx-attach-ring"
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      data-begun={sent > 0 ? '' : undefined}
      aria-hidden="true"
    >
      <circle className="lx-attach-ring-track" cx={middle} cy={middle} r={RADIUS} />
      <circle
        className="lx-attach-ring-fill"
        cx={middle}
        cy={middle}
        r={RADIUS}
        strokeDasharray={LENGTH}
        strokeDashoffset={LENGTH * (1 - shown)}
      />
    </svg>
  )
}

type Preview = NonNullable<Attaching['preview']>

/** What each kind of file shows of itself. */
const THUMBS: { readonly [K in Preview['kind']]: FC<{ readonly url: string }> } = {
  image: ({ url }) => <img className="lx-chip-thumb" src={url} alt="" />,
  video: ({ url }) => (
    <>
      <video className="lx-chip-thumb" src={`${url}#t=0.1`} muted playsInline preload="metadata" />
      <span className="lx-chip-play" aria-hidden="true">
        <Codicon name="play" size={18} />
      </span>
    </>
  ),
}

/** A picture, or a video by its first frame. */
export function AttachThumb({ preview }: { readonly preview: Preview }) {
  const Thumb = THUMBS[preview.kind]
  return <Thumb url={preview.url} />
}

export function AttachingChip(props: { readonly file: Attaching; readonly cancel: () => void }) {
  const { file, cancel } = props
  const percent = Math.round(file.sent * 100)
  return (
    <span
      className={
        file.preview ? 'lx-chip lx-chip-image lx-chip-attaching' : 'lx-chip lx-chip-attaching'
      }
      role="progressbar"
      aria-label={`Attaching ${file.name}`}
      aria-valuenow={percent}
    >
      <span className="lx-chip-main">
        <span className="lx-chip-media">
          {file.preview ? (
            <AttachThumb preview={file.preview} />
          ) : (
            <RefGlyph glyph="file" size={13} path={file.name} />
          )}
          <Ring sent={file.sent} />
        </span>
        <span className="lx-chip-name">{file.name}</span>
      </span>
      <button
        type="button"
        className="lx-chip-remove"
        aria-label={`Stop attaching ${file.name}`}
        title="Stop"
        onClick={cancel}
      >
        <Icon name="cross" size={10} />
      </button>
    </span>
  )
}
