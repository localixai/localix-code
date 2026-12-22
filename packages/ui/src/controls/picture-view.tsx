/**
 * A picture shown large over the window, the one way every picture of the ui is looked at closely:
 * a tool's screenshot, one in an answer, one attached, a picture's file. It comes out of the small
 * one that was pressed, or pinched where it stands, and goes back into it. Pinch, double tap or the wheel bring it closer;
 * dragged any way and let go it shuts, as by a press beside it, Close, Escape and the system's
 * Back. The hands are `picture-hands.ts`.
 */
import type { ComponentPropsWithoutRef, ReactNode, RefObject, SyntheticEvent } from 'react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { Icon } from '../icons/icon.tsx'
import { useSlots } from '../slots.tsx'
import { noLayer, useEscape, useFirstFocus } from './dialog-hooks.ts'
import type { Finger } from './picture-fingers.ts'
import { watchPinch } from './picture-fingers.ts'
import type { PictureHands } from './picture-hands.ts'
import { pictureHands } from './picture-hands.ts'

interface PictureViewProps {
  readonly src: string
  readonly alt: string
  readonly small: RefObject<HTMLImageElement | null>
  readonly held: readonly Finger[]
  readonly gone: () => void
}

/** The keys that bring the picture closer, further and back to its fit. */
const KEYS: Readonly<Record<string, number | 'rest'>> = {
  '+': 1.5,
  '=': 1.5,
  '-': 1 / 1.5,
  '0': 'rest',
}

/** What happens over the picture is not the page's under it, which React would tell it to. */
const own = (event: SyntheticEvent): void => event.stopPropagation()

function PictureView({ src, alt, small, held, gone }: PictureViewProps) {
  const useLayer = useSlots().useLayer ?? noLayer
  const stage = useRef<HTMLDivElement>(null)
  const ground = useRef<HTMLDivElement>(null)
  const picture = useRef<HTMLImageElement>(null)
  const bar = useRef<HTMLDivElement>(null)
  const hands = useRef<PictureHands | null>(null)
  const leave = useCallback(() => hands.current?.leave(), [])
  useLayer(true, leave)
  useEscape(leave)
  useFirstFocus(stage, stage)
  useLayoutEffect(() => {
    if (!stage.current || !ground.current || !picture.current || !bar.current) return undefined
    const taken = pictureHands({
      stage: stage.current,
      picture: picture.current,
      faded: [ground.current, bar.current],
      small: () => small.current,
      held,
      gone,
    })
    hands.current = taken
    return taken.drop
  }, [small, held, gone])
  return createPortal(
    <div
      ref={stage}
      className="lx-ground lx-picture-view"
      role="dialog"
      aria-modal="true"
      aria-label={alt}
      tabIndex={-1}
      onClick={own}
      onPointerDown={own}
      onPointerMove={own}
      onPointerUp={own}
      onPointerOut={own}
      onPointerCancel={own}
      onKeyDown={(event) => {
        const ratio = KEYS[event.key]
        if (ratio !== undefined && !event.metaKey && !event.ctrlKey) hands.current?.zoom(ratio)
      }}
    >
      <div ref={ground} className="lx-picture-ground" aria-hidden="true" />
      <img
        ref={picture}
        className="lx-picture-large"
        src={src}
        alt={alt}
        decoding="sync"
        draggable={false}
      />
      <div ref={bar} className="lx-picture-bar">
        <button type="button" className="lx-picture-close" aria-label="Close" onClick={leave}>
          <Icon name="cross" size={16} />
        </button>
      </div>
    </div>,
    document.body,
  )
}

const BY_PRESS: readonly Finger[] = []

/** A picture that can be looked at closely: `small` goes on its small one, which is out of sight
 *  while `shown`; `view` stands beside it. */
export function useEnlarged(src: string, alt: string) {
  const small = useRef<HTMLImageElement>(null)
  // The fingers that took it up: none by a press; null, it is not shown.
  const [held, setHeld] = useState<readonly Finger[] | null>(null)
  const shown = held !== null
  const open = useCallback(() => setHeld(BY_PRESS), [])
  const gone = useCallback(() => setHeld(null), [])
  // Two fingers on the small one take it up as it is, wherever it stands: in a chat or a sheet.
  useEffect(() => {
    const picture = small.current
    return picture && !shown ? watchPinch(picture, setHeld) : undefined
  }, [shown])
  const view: ReactNode = held ? (
    <PictureView src={src} alt={alt} small={small} held={held} gone={gone} />
  ) : null
  return { small, shown, open, view }
}

type PictureProps = ComponentPropsWithoutRef<'img'> & {
  readonly src: string
  readonly alt: string
}

/** A picture drawn in the page's own text or alone in a tab, which a press shows large; one that
 *  is a link's face stays the link's. */
export function EnlargingPicture({ src, alt, className = '', ...props }: PictureProps) {
  const { small, open, view } = useEnlarged(src, alt === '' ? 'Picture' : alt)
  return (
    <>
      <img
        {...props}
        ref={small}
        className={`lx-enlarging ${className}`.trim()}
        src={src}
        alt={alt}
        onClick={(event) => {
          if (event.currentTarget.closest('a') === null) open()
        }}
      />
      {view}
    </>
  )
}
