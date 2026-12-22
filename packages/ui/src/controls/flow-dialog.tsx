/**
 * The ui's one dialog holding a flow a person watches (`StepFlow`): the same card over the same
 * veil (`dialog-shell.tsx`), Escape closing it and the keys kept inside it while it is open. The
 * flow says its own title and holds its own buttons (its way out, its end's button), so the card
 * has no head or foot of its own.
 */
import { motion, useReducedMotion } from 'motion/react'
import { useRef, type ReactNode } from 'react'

import { usePhoneWindow } from '../lib/screen.ts'
import { useEscape, useFirstFocus } from './dialog-hooks.ts'
import { cardMotion, DialogShell, DialogVeil } from './dialog-shell.tsx'

export interface FlowDialogProps {
  readonly open: boolean
  readonly close: () => void
  /** What the dialog is, for assistive tools: the flow's title. */
  readonly label: string
  readonly children: ReactNode
}

function FlowCard(props: FlowDialogProps) {
  const card = useRef<HTMLDivElement>(null)
  const motionProps = cardMotion(useReducedMotion() ?? false, usePhoneWindow())
  useFirstFocus(card, card)
  useEscape(props.close)
  return (
    <DialogVeil>
      <motion.div
        ref={card}
        className="lx-dialog-card lx-dialog-flow"
        role="dialog"
        aria-modal="true"
        aria-label={props.label}
        tabIndex={-1}
        {...motionProps}
      >
        {props.children}
      </motion.div>
    </DialogVeil>
  )
}

export function FlowDialog(props: FlowDialogProps) {
  return (
    <DialogShell open={props.open} close={props.close}>
      <FlowCard key="flow" {...props} />
    </DialogShell>
  )
}
