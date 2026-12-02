/**
 * The Activity panel: one chain's steps in a layer over the conversation (a pane at its right
 * in an editor tab of 700px and more), its header "← Activity · <summary>" with the chain's
 * facts. It reads the chain from the transcript on every render, so it stays live while the
 * chain works. Escape or Back closes it and the focus goes back to the chain's line; Escape is
 * kept from the composer, so closing the panel never stops a turn.
 */
import { motion, useReducedMotion } from 'motion/react'
import { useEffect, useRef } from 'react'

import { IconButton } from '../../controls/button.tsx'
import type { Step } from '../../lib/rows.ts'
import { chainTools } from '../../lib/rows.ts'
import { summarize } from '../../lib/tool-face.ts'
import { MOTION } from '../../motion/transitions.ts'
import { FactsView, useChainTitle } from './activity-line.tsx'
import { ActivitySteps } from './activity-steps.tsx'

/** Escape closes the panel, before anything under it hears the key. */
function useEscape(close: () => void) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      event.preventDefault()
      close()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [close])
}

export function ActivityPanel(props: {
  readonly steps: readonly Step[]
  readonly close: () => void
}) {
  const { steps, close } = props
  const back = useRef<HTMLButtonElement>(null)
  const still = useReducedMotion() ?? false
  const { face, facts, title } = useChainTitle(steps)
  useEscape(close)
  useEffect(() => back.current?.focus({ preventScroll: true }), [])
  const words = face.live ? title : summarize(chainTools(steps))
  return (
    <motion.section
      className="lx-activity"
      role="dialog"
      aria-label="Activity"
      initial={still ? { opacity: 0 } : { opacity: 0, x: 12 }}
      animate={{ opacity: 1, x: 0 }}
      transition={MOTION.settle}
    >
      <header className="lx-activity-head">
        <IconButton ref={back} icon="back" label="Back" onClick={close} />
        <h2 className="lx-activity-title">Activity</h2>
        <span className="lx-activity-sep" aria-hidden="true">
          ·
        </span>
        <span className="lx-activity-summary">{words}</span>
        <FactsView facts={facts} live={face.live} elapsed={face.elapsed} />
      </header>
      <div className="lx-activity-body">
        <ActivitySteps steps={steps} />
      </div>
    </motion.section>
  )
}
