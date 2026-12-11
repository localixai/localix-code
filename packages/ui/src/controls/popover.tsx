/**
 * A panel floating from its trigger: above or below it, aligned to its start or end, closed by
 * Escape, by a press outside, or by the caller. It arrives in 160ms from a few pixels off its
 * anchor and leaves faster, on the lab's eases; reduced motion fades only. It stays inside the
 * page's width, so a narrow side bar never cuts it. A `fixed` panel is drawn in the page's one
 * floating layer (`body > .lx-float-layer`), out of every row and frame that could clip or shift it.
 */
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import type { ReactNode, RefObject } from 'react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

const SIDES = ['top', 'bottom'] as const
export type Side = (typeof SIDES)[number]

export interface PopoverProps {
  readonly open: boolean
  readonly close: () => void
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
  /** Escape closes it (true by default); false leaves Escape to the panel. */
  readonly escape?: boolean | undefined
  /**
   * The panel stands in the viewport by its anchor's box, drawn in the page's floating layer: for
   * a trigger in a row that clips or contains what leaves it (one that scrolls sideways,
   * `.lx-across`; a tree row that skips paint off screen, `content-visibility`).
   */
  readonly fixed?: boolean | undefined
  /**
   * The panel stands at the top of the page, centred, in the floating layer, by no anchor's box:
   * a finder over everything (the palette). The anchor still holds what a press may not close it.
   */
  readonly spot?: boolean | undefined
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

/** Escape and a press outside close the panel while it is open. */
function useDismiss(at: {
  readonly open: boolean
  readonly close: () => void
  readonly anchor: RefObject<HTMLElement | null>
  readonly panel: RefObject<HTMLElement | null>
  readonly escape: boolean
}) {
  const { open, close, anchor, panel, escape } = at
  useEffect(() => {
    if (!open) return undefined
    const onPointer = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Node)) return
      if (anchor.current?.contains(target) || panel.current?.contains(target)) return
      close()
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !escape) return
      event.stopPropagation()
      close()
    }
    document.addEventListener('pointerdown', onPointer, true)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', onPointer, true)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open, close, anchor, panel, escape])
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

/** Where a spot panel stands: centred, a little under the page's top. */
const SPOT = {
  position: 'fixed',
  top: 'max(48px, 12dvh)',
  left: 0,
  right: 0,
  marginInline: 'auto',
} as const

/** Where a fixed panel stands: by the anchor's box as it opens. */
function useFixedPlace(at: {
  readonly open: boolean
  readonly fixed: boolean
  readonly anchor: RefObject<HTMLElement | null>
  readonly side: Side
  readonly align: 'start' | 'end'
}): FixedPlace | null {
  const { open, fixed, anchor, side, align } = at
  const [place, setPlace] = useState<FixedPlace | null>(null)
  useLayoutEffect(() => {
    const node = anchor.current
    if (!open || !fixed || !node) {
      setPlace(null)
      return
    }
    const box = node.getBoundingClientRect()
    const view = document.documentElement
    setPlace({
      position: 'fixed',
      top: side === 'bottom' ? box.bottom + 4 : 'auto',
      bottom: side === 'top' ? view.clientHeight - box.top + 4 : 'auto',
      left: align === 'start' ? box.left : 'auto',
      right: align === 'end' ? view.clientWidth - box.right : 'auto',
    })
  }, [open, fixed, anchor, side, align])
  return place
}

/** How far the open panel must slide sideways to stay inside the page. */
function useInside(open: boolean, placed: boolean) {
  const panel = useRef<HTMLDivElement>(null)
  const [shift, setShift] = useState(0)
  useLayoutEffect(() => {
    const node = panel.current
    if (!open || !node || placed) {
      setShift(0)
      return
    }
    const box = node.getBoundingClientRect()
    // The app's own box: the page in the editor, a narrower frame on the dev page.
    const page = node.closest('.lx-app')?.getBoundingClientRect()
    const left = (page?.left ?? 0) + EDGE
    const right = box.right - ((page?.right ?? document.documentElement.clientWidth) - EDGE)
    setShift(right > 0 ? -right : box.left < left ? left - box.left : 0)
  }, [open, placed])
  return { panel, shift }
}

/** A fixed or spot panel drawn in the floating layer; any other where it stands. */
function floated(node: ReactNode, layered: boolean): ReactNode {
  if (!layered || typeof document === 'undefined') return node
  return createPortal(node, floatLayer())
}

/** The panel's place: the spot's, the caller's fixed one, or by its anchor slid inside. */
function styleOf(at: {
  readonly spot: boolean
  readonly place: PanelPlace | null
  readonly standing: FixedPlace | null
  readonly shift: number
}) {
  const { spot, place, standing, shift } = at
  if (spot) return SPOT
  if (place) {
    const { left, width, height, above } = place
    return above === undefined
      ? { left, width, height, translate: '0 0' }
      : { left, width, height, bottom: `calc(100% + ${above}px)`, translate: '0 0' }
  }
  return { ...standing, translate: `${shift}px 0` }
}

export function Popover(props: PopoverProps) {
  const { open, close, anchor, side = 'bottom', align = 'start', className, children } = props
  const { place = null, escape = true } = props
  const still = useReducedMotion() ?? false
  const spot = props.spot === true
  const { panel, shift } = useInside(open, place !== null || spot)
  useDismiss({ open, close, anchor, panel, escape })
  const fixed = props.fixed === true && !spot
  const standing = useFixedPlace({ open, fixed, anchor, side, align })
  const style = styleOf({ spot, place, standing, shift })
  const y = still ? 0 : OFFSET[side]
  const floating = (
    <AnimatePresence>
      {open ? (
        <motion.div
          ref={panel}
          style={style}
          className={className ? `lx-popover ${className}` : 'lx-popover'}
          data-side={side}
          data-align={align}
          data-spot={spot || undefined}
          initial={{ opacity: 0, y, scale: still ? 1 : 0.98 }}
          animate={{
            opacity: 1,
            y: 0,
            scale: 1,
            transition: { duration: 0.16, ease: [0.22, 1, 0.36, 1] },
          }}
          exit={{ opacity: 0, y: y / 2, transition: { duration: 0.1, ease: [0.4, 0, 1, 1] } }}
        >
          {children}
        </motion.div>
      ) : null}
    </AnimatePresence>
  )
  return floated(floating, props.fixed === true || spot)
}
