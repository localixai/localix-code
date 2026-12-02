/**
 * A panel floating from its trigger: above or below it, aligned to its start or end, closed by
 * Escape, by a press outside, or by the caller. It arrives in 160ms from a few pixels off its
 * anchor and leaves faster, on the lab's eases; reduced motion fades only. It stays inside the
 * page's width, so a narrow side bar never cuts it.
 */
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import type { ReactNode, RefObject } from 'react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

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
  readonly children: ReactNode
}

export interface PanelPlace {
  readonly left: number
  readonly width: number
  readonly height: number
}

const OFFSET: { readonly [S in Side]: number } = { top: 4, bottom: -4 }

/** Escape and a press outside close the panel while it is open. */
function useDismiss(
  open: boolean,
  close: () => void,
  anchor: RefObject<HTMLElement | null>,
  escape: boolean,
) {
  useEffect(() => {
    if (!open) return undefined
    const onPointer = (event: PointerEvent) => {
      if (event.target instanceof Node && anchor.current?.contains(event.target)) return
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
  }, [open, close, anchor, escape])
}

/** The page's margin a panel keeps from either edge. */
const EDGE = 8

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

export function Popover(props: PopoverProps) {
  const { open, close, anchor, side = 'bottom', align = 'start', className, children } = props
  const { place = null, escape = true } = props
  const still = useReducedMotion() ?? false
  useDismiss(open, close, anchor, escape)
  const { panel, shift } = useInside(open, place !== null)
  const style = place
    ? { left: place.left, width: place.width, height: place.height, translate: '0 0' }
    : { translate: `${shift}px 0` }
  const y = still ? 0 : OFFSET[side]
  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          ref={panel}
          style={style}
          className={className ? `lx-popover ${className}` : 'lx-popover'}
          data-side={side}
          data-align={align}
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
}
