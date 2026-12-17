/**
 * The ui's one dialog holding a flow a person watches (`StepFlow`): the same card over the same
 * veil, in the host's frame where it has one (`Slots.frameDialog`), told to a host's layer stack
 * (the phone's Back), Escape closing it and the keys kept inside it while it is open. The flow
 * says its own title and holds its own buttons (its way out, its end's button), so the card has no
 * head or foot of its own.
 */
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

import { usePhoneWindow } from '../lib/screen.ts'
import { MOTION } from '../motion/transitions.ts'
import { useSlots } from '../slots.tsx'
import { noLayer, useEscape, useFirstFocus } from './dialog-hooks.ts'

export interface FlowDialogProps {
  readonly open: boolean
  readonly close: () => void
  /** What the dialog is, for assistive tools: the flow's title. */
  readonly label: string
  readonly children: ReactNode
}

function FlowCard(props: FlowDialogProps) {
  const card = useRef<HTMLDivElement>(null)
  const phone = usePhoneWindow()
  const still = useReducedMotion() ?? false
  useFirstFocus(card, card)
  useEscape(props.close)
  return (
    <motion.div
      className="lx-dialog lx-ground"
      data-phone={phone || undefined}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: MOTION.in }}
      exit={{ opacity: 0, transition: MOTION.out }}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <motion.div
        ref={card}
        className="lx-dialog-card lx-dialog-flow"
        role="dialog"
        aria-modal="true"
        aria-label={props.label}
        tabIndex={-1}
        initial={
          still ? { opacity: 0 } : { opacity: 0, y: phone ? 16 : -4, scale: phone ? 1 : 0.98 }
        }
        animate={{ opacity: 1, y: 0, scale: 1, transition: still ? MOTION.fade : MOTION.in }}
        exit={{ opacity: 0, transition: MOTION.out }}
      >
        {props.children}
      </motion.div>
    </motion.div>
  )
}

export function FlowDialog(props: FlowDialogProps) {
  const slots = useSlots()
  const useLayer = slots.useLayer ?? noLayer
  useLayer(props.open, props.close)
  if (typeof document === 'undefined') return null
  if (slots.frameDialog) {
    if (!props.open) return null
    return slots.frameDialog(<FlowCard {...props} />, props.close)
  }
  return createPortal(
    <AnimatePresence>{props.open ? <FlowCard key="flow" {...props} /> : null}</AnimatePresence>,
    document.body,
  )
}
