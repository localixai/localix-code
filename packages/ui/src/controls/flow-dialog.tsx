/**
 * The ui's one dialog holding a flow a person watches (`StepFlow`): the same card over the same
 * veil, in the host's frame where it has one (`Slots.frameDialog`), told to a host's layer stack
 * (the phone's Back), Escape closing it and the keys kept inside it while it is open. The flow
 * says its own title and holds its own buttons (its way out, its end's button), so the card has no
 * head or foot of its own.
 */
import { useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

import { usePhoneWindow } from '../lib/screen.ts'
import { useSlots } from '../slots.tsx'
import { noLayer, useEscape, useFirstFocus } from './dialog.tsx'

export interface FlowDialogProps {
  readonly open: boolean
  readonly close: () => void
  /** What the dialog is, for assistive tools: the flow's title. */
  readonly label: string
  readonly children: ReactNode
}

function FlowCard(props: FlowDialogProps) {
  const card = useRef<HTMLDivElement>(null)
  const noField = useRef<HTMLInputElement>(null)
  const phone = usePhoneWindow()
  useFirstFocus(card, card, noField)
  useEscape(props.close)
  return (
    <div
      className="lx-dialog lx-ground"
      data-phone={phone || undefined}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <div
        ref={card}
        className="lx-dialog-card lx-dialog-flow"
        role="dialog"
        aria-modal="true"
        aria-label={props.label}
        tabIndex={-1}
      >
        {props.children}
      </div>
    </div>
  )
}

export function FlowDialog(props: FlowDialogProps) {
  const slots = useSlots()
  const useLayer = slots.useLayer ?? noLayer
  useLayer(props.open, props.close)
  if (!props.open || typeof document === 'undefined') return null
  const card = <FlowCard {...props} />
  if (slots.frameDialog) return slots.frameDialog(card, props.close)
  return createPortal(card, document.body)
}
