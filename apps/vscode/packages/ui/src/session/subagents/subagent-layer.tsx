/**
 * One subagent's own conversation in a layer over the session's: a trail "Chat › explore › …"
 * whose crumbs go up, Back (to the subagent above, or the chat), the previous and next subagent
 * of the session (also ← and →), its steps drawn as the chat draws its own (activity lines, the
 * subagents it launched as cards), and its report once it is done. The composer stays the
 * session's, and the layer says so. Escape closes it, unless the Activity panel is over it.
 */
import type { SubagentView } from '@localix-acp/contracts'
import { motion, useReducedMotion } from 'motion/react'
import { useEffect, useMemo, useRef } from 'react'

import { IconButton } from '../../controls/button.tsx'
import { toRows } from '../../lib/rows.ts'
import { itemsOf, neighbour, PHASES, subagentName, subagentPath } from '../../lib/subagents.ts'
import { MOTION } from '../../motion/transitions.ts'
import { Markdown } from '../items/markdown.tsx'
import { RowView } from '../row-view.tsx'
import { PhaseMark, StopSubagent } from './subagent-card.tsx'
import { useSubagents } from './subagents-context.tsx'

/** A key pressed while typing belongs to the field. */
const typing = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable || /^(INPUT|TEXTAREA)$/.test(target.tagName))

/** Escape closes, ← and → step through the session's subagents. */
function useLayerKeys(keys: Readonly<Record<string, (() => void) | null>>) {
  const latest = useRef(keys)
  latest.current = keys
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (typing(event.target) || document.querySelector('.lx-activity')) return
      const run = latest.current[event.key]
      if (!run) return
      event.stopPropagation()
      event.preventDefault()
      run()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [])
}

function Trail({ path }: { readonly path: readonly SubagentView[] }) {
  const subagents = useSubagents()
  return (
    <nav className="lx-subagent-trail" aria-label="Where this subagent stands">
      <button type="button" className="lx-link-button" onClick={subagents.close}>
        Chat
      </button>
      {path.map((one, index) => (
        <span key={one.id} className="lx-subagent-crumb">
          <span aria-hidden="true">›</span>
          {index === path.length - 1 ? (
            <span aria-current="page">{subagentName(one)}</span>
          ) : (
            <button type="button" className="lx-link-button" onClick={() => subagents.open(one.id)}>
              {subagentName(one)}
            </button>
          )}
        </span>
      ))}
    </nav>
  )
}

export function SubagentLayer({ subagent }: { readonly subagent: SubagentView }) {
  const subagents = useSubagents()
  const still = useReducedMotion() ?? false
  const back = useRef<HTMLButtonElement>(null)
  const path = useMemo(() => subagentPath(subagents.all, subagent.id), [subagents.all, subagent.id])
  const rows = useMemo(
    () => toRows(itemsOf(subagents.items, subagent.id)),
    [subagents.items, subagent.id],
  )
  const previous = neighbour(subagents.all, subagent.id, -1)
  const next = neighbour(subagents.all, subagent.id, 1)
  const up = path.at(-2)
  const goBack = up ? () => subagents.open(up.id) : subagents.close
  useLayerKeys({
    Escape: subagents.close,
    ArrowLeft: previous ? () => subagents.open(previous) : null,
    ArrowRight: next ? () => subagents.open(next) : null,
  })
  useEffect(() => back.current?.focus({ preventScroll: true }), [subagent.id])
  return (
    <motion.section
      className="lx-subagent-layer"
      role="dialog"
      aria-label={`Subagent ${subagentName(subagent)}`}
      initial={still ? { opacity: 0 } : { opacity: 0, x: 12 }}
      animate={{ opacity: 1, x: 0 }}
      transition={MOTION.settle}
    >
      <header className="lx-activity-head lx-subagent-bar">
        <IconButton ref={back} icon="back" label="Back" onClick={goBack} />
        <Trail path={path} />
        <IconButton
          icon="chevron-right"
          label="Previous subagent"
          className="lx-flip"
          disabled={!previous}
          onClick={() => previous && subagents.open(previous)}
        />
        <IconButton
          icon="chevron-right"
          label="Next subagent"
          disabled={!next}
          onClick={() => next && subagents.open(next)}
        />
      </header>
      <div className="lx-subagent-status">
        <PhaseMark subagent={subagent} />
        <span>{PHASES[subagent.phase].words}</span>
        <span className="lx-subagent-task">{subagent.title}</span>
        <StopSubagent subagent={subagent} />
      </div>
      <div className="lx-activity-body lx-log">
        {rows.length === 0 ? <p className="lx-quiet">No steps yet.</p> : null}
        {rows.map((row) => (
          <RowView key={row.id} row={row} fresh={false} />
        ))}
        {subagent.report ? (
          <section className="lx-subagent-report" aria-label="Report">
            <h3 className="lx-usage-title">Report</h3>
            <Markdown text={subagent.report} />
          </section>
        ) : null}
      </div>
      <p className="lx-subagent-note">Messages go to the main agent</p>
    </motion.section>
  )
}
