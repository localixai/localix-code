/**
 * The ui's drawer: a sheet that rises from the bottom of the page over a veil, as wide as the page
 * up to a reading width, most of its height (or, with `fit`, the height of what it holds), for a
 * choice that needs room (the model picker, a server of the phone). A click on the veil or Escape
 * closes it (Escape is its content's to handle, so a field inside can take it first); a host with
 * a layer stack (the phone's Back) is told it opened (`Slots.useLayer`). Its content keeps the
 * focus it takes; closing gives it back to the opener.
 *
 * Where the main pointer is a finger it is the same sheet moved by the hand (`touch-sheet.tsx`):
 * dragged down to shut, with its stops when it has them (`stops`), its list scrolling first; a
 * part that keeps its own drags (a terminal, `data-vaul-no-drag`) never moves it. With a head
 * (`head`) it shows its name and Close. With a mouse it keeps the look and the ways of a window.
 */
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import type { ReactNode } from 'react'
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'

import { useCoarse } from '../lib/screen.ts'
import { MOTION } from '../motion/transitions.ts'
import { useSlots } from '../slots.tsx'
import { noLayer, useEscape } from './dialog-hooks.ts'
import type { SheetHead } from './sheet-head.tsx'
import { SheetHeadRow } from './sheet-head.tsx'
import { TouchSheet } from './touch-sheet.tsx'

export interface DrawerProps {
  readonly open: boolean
  readonly close: () => void
  /** Its name for assistive tools. */
  readonly title: string
  readonly className?: string
  /**
   * Under a finger, the heights it stops at as shares of the screen (`[0.55, 1]`): it opens at the
   * first, a swipe up takes it to the whole screen, a swipe down back, then shut.
   */
  readonly stops?: readonly number[]
  /** It takes the height of what it holds, up to its greatest, rather than most of the page. */
  readonly fit?: boolean
  /**
   * A head under the grip that shows the title, with what leads it and goes beside it, and Close
   * (`sheet-head.tsx`): for a sheet that shows a thing by its name, a file or a page of the app.
   */
  readonly head?: SheetHead
  readonly children: ReactNode
}

function DesktopDrawer(props: {
  readonly close: () => void
  readonly title: string
  readonly look: string
  readonly fit: boolean | undefined
  readonly head: SheetHead | undefined
  readonly children: ReactNode
}) {
  const { close, title, look, fit, head, children } = props
  const still = useReducedMotion() ?? false
  const sheet = useRef<HTMLElement>(null)
  useEscape(close)
  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (!sheet.current?.contains(document.activeElement)) {
      sheet.current?.focus({ preventScroll: true })
    }
    return () => {
      before?.focus({ preventScroll: true })
    }
  }, [])
  return (
    <motion.div
      className="lx-app lx-drawer-layer"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: MOTION.in }}
      exit={{ opacity: 0, transition: MOTION.out }}
    >
      <div
        className="lx-drawer-veil"
        aria-hidden="true"
        onMouseDown={(event) => event.preventDefault()}
        onClick={close}
      />
      <motion.section
        ref={sheet}
        tabIndex={-1}
        className={look}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-fit={fit ? '' : undefined}
        initial={still ? { opacity: 0 } : { opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0, transition: still ? MOTION.fade : MOTION.settle }}
        exit={{ opacity: 0, transition: MOTION.out }}
      >
        <div className="lx-drawer-grip" aria-hidden="true" />
        {head ? <SheetHeadRow title={title} head={head} close={close} /> : null}
        {children}
      </motion.section>
    </motion.div>
  )
}

export function Drawer(props: DrawerProps) {
  const { open, close, title, className, stops, fit, head, children } = props
  const useLayer = useSlots().useLayer ?? noLayer
  const finger = useCoarse()
  useLayer(open, close)
  const look = className ? `lx-drawer ${className}` : 'lx-drawer'
  if (typeof document === 'undefined') return null
  if (finger) {
    return (
      <TouchSheet
        open={open}
        close={close}
        title={title}
        className={look}
        {...(stops ? { stops } : {})}
        {...(fit ? { fit } : {})}
      >
        {head ? <SheetHeadRow title={title} head={head} close={close} /> : null}
        {children}
      </TouchSheet>
    )
  }
  return createPortal(
    <AnimatePresence>
      {open ? (
        <DesktopDrawer key="drawer" close={close} title={title} look={look} fit={fit} head={head}>
          {children}
        </DesktopDrawer>
      ) : null}
    </AnimatePresence>,
    document.body,
  )
}
