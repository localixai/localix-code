/**
 * Where a composer's picker is drawn: in the host's own frame when it gives one (`Slots.panel`,
 * the phone's sheet from the bottom with its swipes), else in the ui's drawer from the bottom
 * (`drawer`: the model picker, which needs room; where the chat is a pane of a bigger window, the
 * web's, it rises over the composer instead, as wide as it, unless a finger is the pointer), else
 * in a popover over its chip (the model's settings). Under a finger both open in the same sheet.
 */
import type { ReactNode, RefObject } from 'react'
import { useLayoutEffect, useState } from 'react'

import type { PanelPlace } from '../../controls/popover.tsx'
import { Drawer } from '../../controls/drawer.tsx'
import { Popover } from '../../controls/popover.tsx'
import { useCoarse } from '../../lib/screen.ts'
import { SHEET_STOPS } from '../../lib/sheet-moves.ts'
import { useSlots } from '../../slots.tsx'

/** The most a picker over the composer stands, the room it keeps at the top of the window when
 *  no chat pane holds it, and its gap from the composer and from the pane's top. */
const OVER_HEIGHT = 520
const OVER_ROOM = 56
const OVER_GAP = 6
const OVER_LEAST = 240

/**
 * Over the composer, from the chip's and the composer's boxes and the top of the pane that holds
 * them: the composer's left edge and width, as tall as the pane leaves room for, so it never
 * climbs over the pane's tab row or the window's title bar.
 */
export function placeOver(
  at: Pick<DOMRectReadOnly, 'left' | 'top'>,
  box: Pick<DOMRectReadOnly, 'left' | 'top' | 'width'>,
  paneTop: number,
): PanelPlace {
  const room = box.top - paneTop - 2 * OVER_GAP
  const height = Math.max(OVER_LEAST, Math.min(OVER_HEIGHT, room))
  // Its foot a little over the composer's top, so the field stays in sight under it.
  const above = at.top - box.top + OVER_GAP
  return { left: box.left - at.left, width: box.width, height, above }
}

/** Over the composer `anchor` is in, inside the chat pane (`.lx-session`) around it. */
function overComposer(anchor: HTMLElement): PanelPlace | null {
  const composer = anchor.closest<HTMLElement>('.lx-composer')
  if (!composer) return null
  const pane = composer.closest<HTMLElement>('.lx-session')
  const paneTop = pane ? pane.getBoundingClientRect().top : OVER_ROOM
  return placeOver(anchor.getBoundingClientRect(), composer.getBoundingClientRect(), paneTop)
}

/** The place over the composer, measured as the picker opens and again as the window resizes,
 *  so a window made smaller or narrower while it is up never leaves it standing past the pane. */
function useOverComposer(open: boolean, on: boolean, anchor: RefObject<HTMLElement | null>) {
  const [place, setPlace] = useState<PanelPlace | null>(null)
  useLayoutEffect(() => {
    const measure = () => {
      const node = anchor.current
      setPlace(open && on && node ? overComposer(node) : null)
    }
    measure()
    if (!open || !on) return undefined
    globalThis.addEventListener('resize', measure)
    return () => globalThis.removeEventListener('resize', measure)
  }, [open, on, anchor])
  return place
}

export function PickerFrame(props: {
  readonly open: boolean
  /** Where the popover stands, measured by its chip; null leaves it to the popover's side. */
  readonly place: PanelPlace | null
  readonly close: () => void
  readonly anchor: RefObject<HTMLDivElement | null>
  /** The frame's name for assistive tools (the phone's sheet shows none). */
  readonly title: string
  readonly className: string
  /** Whether the popover waits for its place before it opens. */
  readonly placed?: boolean
  /** Drawn in the drawer rather than a popover. */
  readonly drawer?: boolean
  readonly children: ReactNode
}) {
  const slots = useSlots()
  const frame = slots.panel
  // Under a finger the picker is the ui's one bottom sheet, as every menu there is.
  const finger = useCoarse()
  const over = props.drawer === true && slots.pickerOverComposer === true && !finger
  const overPlace = useOverComposer(props.open, over, props.anchor)
  if (frame)
    return frame({ open: props.open, title: props.title, close: props.close, body: props.children })
  if (over)
    return (
      <Popover
        open={props.open && overPlace !== null}
        close={props.close}
        anchor={props.anchor}
        side="top"
        className={`${props.className} lx-picker-over`}
        place={overPlace}
        escape={false}
      >
        {props.children}
      </Popover>
    )
  if (props.drawer || finger)
    return (
      <Drawer
        open={props.open}
        close={props.close}
        title={props.title}
        className={props.className}
        // The model picker keeps its height through its agents, its search and its pages: what is
        // under the finger stays there. A shorter menu is as tall as what it holds.
        {...(props.drawer ? { stops: SHEET_STOPS.document } : { fit: true })}
      >
        {props.children}
      </Drawer>
    )
  const ready = props.placed === false || props.place !== null
  return (
    <Popover
      open={props.open && ready}
      close={props.close}
      anchor={props.anchor}
      side="top"
      className={props.className}
      {...(props.place ? { place: props.place } : {})}
      escape={false}
    >
      {props.children}
    </Popover>
  )
}
