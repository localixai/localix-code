/**
 * First steps over a window: the frame (`steps-frame.tsx`) on a card over the veil of every dialog, and the whole screen on a
 * phone, where the phone's Back leaves it.
 */
import { motion, useReducedMotion } from 'motion/react'
import { useRef } from 'react'

import { useEscape, useFirstFocus } from '../controls/dialog-hooks.ts'
import { cardMotion, DialogShell, DialogVeil } from '../controls/dialog-shell.tsx'
import { usePhoneWindow } from '../lib/screen.ts'
import type { StepsFrameProps } from './steps-frame.tsx'
import { StepsFrame } from './steps-frame.tsx'

function Card(props: StepsFrameProps & { readonly name: string }) {
  const card = useRef<HTMLDivElement>(null)
  useFirstFocus(card, card)
  useEscape(props.done)
  return (
    <motion.div
      ref={card}
      className="lx-dialog-card lx-steps-card"
      role="dialog"
      aria-modal="true"
      aria-label={props.name}
      {...cardMotion(useReducedMotion() === true, usePhoneWindow())}
    >
      <StepsFrame {...props} />
    </motion.div>
  )
}

export function StepsDialog(
  props: StepsFrameProps & { readonly open: boolean; readonly name: string },
) {
  return (
    <DialogShell open={props.open} close={props.done}>
      <DialogVeil>
        <Card {...props} />
      </DialogVeil>
    </DialogShell>
  )
}
