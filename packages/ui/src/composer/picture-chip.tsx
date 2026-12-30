/**
 * A picture attached, as its chip, in the draft and once sent: small beside its name, larger over
 * it while a mouse points at it or the keyboard is on it, and whole on a press. The larger one is
 * the ui's popover in the page's floating layer, so the field it stands in never cuts it; where
 * nothing floats there is the press alone (`in-page.tsx`).
 */
import type { DraftPart, Intent } from '@localix-code/contracts'
import type { KeyboardEvent, ReactNode } from 'react'
import { useCallback, useRef, useState } from 'react'

import { useCan } from '../abilities.tsx'
import { usePointing } from '../controls/in-page.tsx'
import { useEnlarged } from '../controls/picture-view.tsx'
import { Popover } from '../controls/popover.tsx'
import { useCoarse } from '../lib/screen.ts'

type Picture = Extract<DraftPart, { readonly kind: 'image' }>

/** What a press on it does: the host's own preview where it has one and a mouse is the pointer,
 *  else the picture large in the page. */
function usePress(part: Picture, name: string, src: string, post: (intent: Intent) => void) {
  const opens = useCan('image.open')
  const byHand = useCoarse()
  const large = useEnlarged(src, name)
  const show = () => post({ type: 'image.open', mime: part.mime, data: part.data, name: part.name })
  return { large, press: opens && !byHand ? show : large.open }
}

export function PictureChip(props: {
  readonly part: Picture
  readonly name: string
  readonly post: (intent: Intent) => void
  readonly onKeyDown?: (event: KeyboardEvent) => void
  /** What the chip holds beside the picture and its name: its × in the draft. */
  readonly children?: ReactNode
}) {
  const { part, name, post, onKeyDown, children } = props
  const src = `data:${part.mime};base64,${part.data}`
  const { large, press } = usePress(part, name, src, post)
  const chip = useRef<HTMLSpanElement>(null)
  const [near, setNear] = useState(false)
  const pointing = usePointing()
  const away = useCallback(() => setNear(false), [])
  return (
    <span
      ref={chip}
      className="lx-chip lx-chip-image"
      // A finger's tap opens the picture whole: only a mouse has a pointing to answer.
      onPointerEnter={(event) => (event.pointerType === 'mouse' ? setNear(true) : undefined)}
      onPointerLeave={away}
      onBlur={away}
    >
      <button
        type="button"
        className="lx-chip-main"
        title={`Open ${name}`}
        onClick={() => {
          away()
          press()
        }}
        onFocus={(event) => setNear(event.currentTarget.matches(':focus-visible'))}
        onKeyDown={onKeyDown}
      >
        <span className="lx-chip-media">
          <img ref={large.small} className="lx-chip-thumb" src={src} alt="" />
        </span>
        <span className="lx-chip-name">{name}</span>
      </button>
      {children}
      <Popover
        open={near && pointing}
        close={away}
        anchor={chip}
        side="top"
        fixed
        className="lx-chip-preview"
      >
        <img src={src} alt="" aria-hidden="true" />
      </Popover>
      {large.view}
    </span>
  )
}
