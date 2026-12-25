/**
 * What every dialog of the ui stands in: its layer over the page, told to a host's layer stack
 * (the phone's Back, `Slots.useLayer`) and to the phone itself (`useBackLayer`) as it opens and
 * closes, and the veil its card stands on,
 * which keeps the pointer from what is under it. The card itself is each dialog's own.
 */
import { AnimatePresence, motion } from 'motion/react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'

import { useBackLayer } from '../lib/back-steps.ts'
import { usePhoneWindow } from '../lib/screen.ts'
import { MOTION } from '../motion/transitions.ts'
import { useSlots } from '../slots.tsx'
import { noLayer } from './dialog-hooks.ts'

/** How a dialog's card comes and goes: a fade alone where less motion is asked for. */
export function cardMotion(still: boolean, phone: boolean) {
  return {
    initial: still ? { opacity: 0 } : { opacity: 0, y: phone ? 16 : -4, scale: phone ? 1 : 0.98 },
    animate: { opacity: 1, y: 0, scale: 1, transition: still ? MOTION.fade : MOTION.in },
    exit: { opacity: 0, transition: MOTION.out },
  }
}

/** The dialog's layer: `children` is its card, keyed, drawn until it has left. */
export function DialogShell(props: {
  readonly open: boolean
  readonly close: () => void
  readonly children: ReactNode
}) {
  const useLayer = useSlots().useLayer ?? noLayer
  useLayer(props.open, props.close)
  useBackLayer(props.open)
  if (typeof document === 'undefined') return null
  return createPortal(
    <AnimatePresence>{props.open ? props.children : null}</AnimatePresence>,
    document.body,
  )
}

/** The veil over the page, the card in it. */
export function DialogVeil({ children }: { readonly children: ReactNode }) {
  return (
    <motion.div
      className="lx-dialog lx-ground"
      data-phone={usePhoneWindow() || undefined}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: MOTION.in }}
      exit={{ opacity: 0, transition: MOTION.out }}
      onPointerDown={(event) => event.stopPropagation()}
    >
      {children}
    </motion.div>
  )
}
