/**
 * A panel floating from its trigger: above or below it, aligned to its start or end, closed by
 * Escape, by a press outside, by the focus going elsewhere on the page, or by the caller. It arrives in 160ms from a few pixels off its
 * anchor and leaves faster, on the lab's eases; reduced motion fades only. It stays inside the
 * page's width, so a narrow side bar never cuts it. A `fixed` panel is drawn in the page's one
 * floating layer (`body > .lx-float-layer`), out of every row and frame that could clip or shift it.
 * An `over` panel stands on its anchor itself, in that layer too: it only fades, so nothing under
 * it seems to move, and the page under it takes no press while it is up. A menu under a finger is
 * not a popover: it is the ui's one bottom sheet (`Drawer`, `menu.tsx`).
 */
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import type { ReactNode, RefObject } from 'react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { useBackLayer } from '../lib/back-steps.ts'
import { MOTION } from '../motion/transitions.ts'
import { onFloating } from './dialog-hooks.ts'

const SIDES = ['top', 'bottom'] as const
export type Side = (typeof SIDES)[number]

export interface PopoverProps {
  readonly open: boolean
  readonly close: () => void
  /** Called on Escape instead of `close` (e.g., to restore focus to the trigger while outside
   *  clicks leave focus where the pointer landed). */
  readonly onEscape?: (() => void) | undefined
  /** The element the panel belongs to (trigger and panel): a press inside it does not close. */
  readonly anchor: RefObject<HTMLElement | null>
  readonly side?: Side | undefined
  readonly align?: 'start' | 'end' | undefined
  readonly className?: string
  /**
   * A place fixed once by the caller (left from the anchor, width and height in pixels): the
   * panel then never moves or resizes while open, whatever its content does.
   */
  readonly place?: PanelPlace | null | undefined
  /** Escape closes it (true by default); false leaves Escape to the panel while it has focus. */
  readonly escape?: boolean | undefined
  /**
   * The panel stands in the viewport by its anchor's box, drawn in the page's floating layer: for
   * a trigger in a row that clips or contains what leaves it (one that scrolls sideways,
   * `.lx-across`; a tree row that skips paint off screen, `content-visibility`).
   */
  readonly fixed?: boolean | undefined
  /**
   * The panel stands over its anchor, its top on the anchor's top, centred on it and at least
   * this many pixels wide (kept inside the page): a field that opens in place into a frame with
   * its list (the title bar's search). The anchor's height is the panel's `--lx-over-height`, so
   * the panel's first row lies exactly on it. The page under it takes no press while it is up:
   * a press outside only closes it.
   */
  readonly over?: number | undefined
  readonly children: ReactNode
}

export interface PanelPlace {
  readonly left: number
  readonly width: number
  readonly height: number
  /** Over the anchor, how far above its top the panel's foot stands (a picker over a whole
   *  composer, not just its chip); the side's own gap when none. */
  readonly above?: number
}

const OFFSET: { readonly [S in Side]: number } = { top: 4, bottom: -4 }

/** Escape, a press outside and the focus gone elsewhere close the panel while it is open. */
function useDismiss(at: {
  readonly open: boolean
  readonly close: () => void
  readonly onEscape: () => void
  readonly anchor: RefObject<HTMLElement | null>
  readonly panel: RefObject<HTMLElement | null>
  readonly escape: boolean
}) {
  const { open, close, onEscape, anchor, panel, escape } = at
  useEffect(() => {
    if (!open) return undefined
    const onPointer = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Node)) return
      if (anchor.current?.contains(target) || panel.current?.contains(target)) return
      close()
    }
    // Tab past its last control: the keys are the page's again. A menu or a dialog opened over the
    // panel has the focus as part of it.
    const onFocus = (event: FocusEvent) => {
      const target = event.target
      if (!(target instanceof Element) || onFloating(target)) return
      if (!anchor.current?.contains(target)) close()
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      // A panel that takes Escape itself hears it only from inside: with the focus elsewhere (a
      // tap left it on the page, the phone's Back sent the key there), the popover shuts.
      if (!escape && panel.current?.contains(document.activeElement)) return
      event.stopPropagation()
      onEscape()
    }
    document.addEventListener('pointerdown', onPointer, true)
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('focusin', onFocus)
    return () => {
      document.removeEventListener('focusin', onFocus)
      document.removeEventListener('pointerdown', onPointer, true)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open, close, onEscape, anchor, panel, escape])
}

/** The page's one floating layer, made on first use: it covers the viewport, so a fixed panel's
 * place in it is its place in the viewport, and it lets every press it does not catch through. */
function floatLayer(): HTMLElement {
  const found = document.querySelector<HTMLElement>('body > .lx-float-layer')
  if (found) return found
  const layer = document.createElement('div')
  layer.className = 'lx-app lx-float-layer'
  document.body.append(layer)
  return layer
}

/** The page's margin a panel keeps from either edge. */
const EDGE = 8

/** Where a fixed panel stands, in the viewport's pixels. */
interface FixedPlace {
  readonly position: 'fixed'
  readonly top: number | 'auto'
  readonly bottom: number | 'auto'
  readonly left: number | 'auto'
  readonly right: number | 'auto'
}

/** Where an over panel stands, in the viewport's pixels: on its anchor, centred on it. */
interface OverPlace {
  readonly position: 'fixed'
  readonly top: number
  readonly left: number
  readonly width: number
  readonly '--lx-over-height': string
}

/** The place of a panel at least `least` wide over the anchor's `box`, inside the page. */
export function overPlace(
  box: Pick<DOMRectReadOnly, 'left' | 'top' | 'width' | 'height'>,
  least: number,
  page: number,
): OverPlace {
  const width = Math.min(Math.max(box.width, least), page - 2 * EDGE)
  const centred = box.left + box.width / 2 - width / 2
  const left = Math.min(Math.max(centred, EDGE), page - EDGE - width)
  return { position: 'fixed', top: box.top, left, width, '--lx-over-height': `${box.height}px` }
}

/** Where an over panel stands: on its anchor as it opens, again as the page is resized. */
function useOverPlace(
  open: boolean,
  least: number | null,
  anchor: RefObject<HTMLElement | null>,
): OverPlace | null {
  const [place, setPlace] = useState<OverPlace | null>(null)
  useLayoutEffect(() => {
    if (!open || least === null) {
      setPlace(null)
      return undefined
    }
    const measure = () => {
      const node = anchor.current
      if (node)
        setPlace(
          overPlace(node.getBoundingClientRect(), least, document.documentElement.clientWidth),
        )
    }
    measure()
    globalThis.addEventListener('resize', measure)
    return () => globalThis.removeEventListener('resize', measure)
  }, [open, least, anchor])
  return place
}

/** Minimum vertical clearance before flipping a fixed popover to the opposite side. */
const FLIP_MIN = 200

/** Where a fixed panel stands: by the anchor's box as it opens, flipping vertically if cramped. */
function useFixedPlace(at: {
  readonly open: boolean
  readonly fixed: boolean
  readonly anchor: RefObject<HTMLElement | null>
  readonly side: Side
  readonly align: 'start' | 'end'
}): { readonly place: FixedPlace | null; readonly side: Side } {
  const { open, fixed, anchor, side, align } = at
  const [state, setState] = useState<{ readonly place: FixedPlace | null; readonly side: Side }>({
    place: null,
    side,
  })
  useLayoutEffect(() => {
    const first = anchor.current
    if (!open || !fixed || !first) {
      setState({ place: null, side })
      return undefined
    }
    const doc = first.ownerDocument
    const win = doc.defaultView ?? globalThis
    const measure = () => {
      const node = anchor.current
      if (!node || !node.isConnected) return
      const box = node.getBoundingClientRect()
      const view = doc.documentElement
      const spaceBelow = view.clientHeight - box.bottom - EDGE
      const spaceAbove = box.top - EDGE
      const resolved: Side =
        side === 'bottom' && spaceBelow < FLIP_MIN && spaceAbove > spaceBelow
          ? 'top'
          : side === 'top' && spaceAbove < FLIP_MIN && spaceBelow > spaceAbove
            ? 'bottom'
            : side
      setState({
        side: resolved,
        place: {
          position: 'fixed',
          top: resolved === 'bottom' ? box.bottom + 4 : 'auto',
          bottom: resolved === 'top' ? view.clientHeight - box.top + 4 : 'auto',
          left: align === 'start' ? box.left : 'auto',
          right: align === 'end' ? view.clientWidth - box.right : 'auto',
        },
      })
    }
    measure()
    win.addEventListener('resize', measure)
    doc.addEventListener('scroll', measure, true)
    return () => {
      win.removeEventListener('resize', measure)
      doc.removeEventListener('scroll', measure, true)
    }
  }, [open, fixed, anchor, side, align])
  return state
}

/** How far the open panel must slide sideways to stay inside the page: measured again once a fixed
 *  panel stands where its anchor puts it (`standing`), with the slide already applied taken off. */
function useInside(open: boolean, placed: boolean, standing: FixedPlace | null) {
  const panel = useRef<HTMLDivElement>(null)
  const [shift, setShift] = useState(0)
  const applied = useRef(0)
  useLayoutEffect(() => {
    const node = panel.current
    if (!open || !node || placed) {
      applied.current = 0
      setShift(0)
      return
    }
    // Its laid-out width, not its drawn one: as it arrives it is a little scaled down, and a
    // box measured then would leave its full width a few pixels past the page's margin.
    const drawn = node.getBoundingClientRect()
    const from = drawn.left - applied.current
    const box = { left: from, right: from + node.offsetWidth }
    // The app's own box: the page in the editor, a narrower frame on the dev page.
    const page = node.closest('.lx-app')?.getBoundingClientRect()
    const left = (page?.left ?? 0) + EDGE
    const right = box.right - ((page?.right ?? document.documentElement.clientWidth) - EDGE)
    const next = right > 0 ? -right : box.left < left ? left - box.left : 0
    applied.current = next
    setShift(next)
  }, [open, placed, standing])
  return { panel, shift }
}

/** A fixed or over panel drawn in the floating layer; any other where it stands. */
function floated(node: ReactNode, layered: boolean): ReactNode {
  if (!layered || typeof document === 'undefined') return node
  return createPortal(node, floatLayer())
}

/** The panel's place: over its anchor, the caller's fixed one, or by its anchor slid inside. */
function styleOf(at: {
  readonly over: OverPlace | null
  readonly place: PanelPlace | null
  readonly standing: FixedPlace | null
  readonly shift: number
}) {
  const { over, place, standing, shift } = at
  if (over) return over
  if (place) {
    const { left, width, height, above } = place
    return above === undefined
      ? { left, width, height, translate: '0 0' }
      : { left, width, height, bottom: `calc(100% + ${above}px)`, translate: '0 0' }
  }
  return { ...standing, translate: `${shift}px 0` }
}

/** Where the open panel stands, by whichever of its ways the caller asked; `ready` once known. */
function usePanelPlace(props: PopoverProps, side: Side, align: 'start' | 'end') {
  const { open, anchor } = props
  const place = props.place ?? null
  const least = props.over ?? null
  const fixed = props.fixed === true && least === null
  const { place: standing, side: resolvedSide } = useFixedPlace({
    open,
    fixed,
    anchor,
    side,
    align,
  })
  const { panel, shift } = useInside(open, place !== null || least !== null, standing)
  const over = useOverPlace(open, least, anchor)
  const style = styleOf({ over, place, standing, shift })
  return {
    panel,
    style,
    side: resolvedSide,
    ready: least === null || over !== null,
    over: least !== null,
    // Drawn in the floating layer, out of every frame that could clip it.
    layered: props.fixed === true || least !== null,
  }
}

/** How the panel comes and goes: over its anchor it only fades, since a slide or a scale would
 *  move the field the person pressed; a dropdown slides from its trigger and exits fade-only so
 *  dismissal feels crisp; under Reduce Motion each only fades. */
function motionOf(at: { readonly still: boolean; readonly over: boolean; readonly side: Side }) {
  const { still, over, side } = at
  const y = still || over ? 0 : OFFSET[side]
  return {
    initial: { opacity: 0, y, scale: still || over ? 1 : 0.98 },
    animate: { opacity: 1, y: 0, scale: 1, transition: still ? MOTION.fade : MOTION.in },
    exit: { opacity: 0, transition: MOTION.out },
  }
}

export function Popover(props: PopoverProps) {
  const { open, close, anchor, side = 'bottom', align = 'start', className, children } = props
  const {
    panel,
    style,
    side: resolvedSide,
    ready,
    over,
    layered,
  } = usePanelPlace(props, side, align)
  useDismiss({
    open,
    close,
    onEscape: props.onEscape ?? close,
    anchor,
    panel,
    escape: props.escape ?? true,
  })
  useBackLayer(open)
  const moves = motionOf({ still: useReducedMotion() ?? false, over, side: resolvedSide })
  const floating = (
    <>
      {/* Under an over panel: the page takes no press while it is up, one only closes it. */}
      {open && over ? <div className="lx-popover-shield" /> : null}
      <AnimatePresence>
        {open && ready ? (
          <motion.div
            ref={panel}
            style={style}
            className={`lx-popover ${className ?? ''}`}
            data-side={resolvedSide}
            data-align={align}
            data-over={over || undefined}
            {...moves}
          >
            {children}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </>
  )
  return floated(floating, layered)
}
