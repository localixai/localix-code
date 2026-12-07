/**
 * One subagent's own conversation in the chat's place: a trail "Chat › explore › …" whose crumbs
 * go up (the chat's crumb carries a dot while its turn runs, a warning tone while it waits on the
 * person), Back (to the subagent above, or the chat), the previous and next subagent of the
 * session (also ← and →); then the task it was given, as the message that started it, its steps
 * drawn as the chat draws its own (the subagents it launched as cards), and its report as its
 * answer once it is done. The composer under it shows the subagent's panel in the field's place
 * (`dock/subagent-panel.tsx`). Escape goes up a level, unless the key belongs to the composer (a
 * question there takes Escape as its refusal).
 */
import type { SubagentView, TurnState } from '@localix-code/contracts'
import { motion, useReducedMotion } from 'motion/react'
import { useEffect, useMemo, useRef } from 'react'

import { IconButton } from '../../controls/button.tsx'
import { toRows } from '../../lib/rows.ts'
import { neighbour, ownItems, reportOf, subagentName, subagentPath } from '../../lib/subagents.ts'
import { MOTION } from '../../motion/transitions.ts'
import { Markdown } from '../items/markdown.tsx'
import { RowView } from '../row-view.tsx'
import { useEdges } from '../../lib/use-edges.ts'
import { useSubagentItems, useSubagents } from './subagents-context.tsx'

/** A key pressed while typing, or in the composer, belongs there. */
const theirs = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) ||
    target.closest('.lx-composer') !== null)

/** Escape goes up, ← and → step through the session's subagents. */
function useLayerKeys(keys: Readonly<Record<string, (() => void) | null>>) {
  const latest = useRef(keys)
  latest.current = keys
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey) return
      if (theirs(event.target)) return
      const key = event.altKey && event.key === 'ArrowLeft' ? 'Escape' : event.key
      const run = latest.current[key]
      if (!run) return
      event.stopPropagation()
      event.preventDefault()
      run()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [])
}

/** The chat's crumb's dot: its turn at work, or waiting on the person. */
const CHAT_DOT: { readonly [T in TurnState]: string | null } = {
  idle: null,
  running: 'running',
  waiting: 'waiting',
}

function Trail({
  path,
  turn,
}: {
  readonly path: readonly SubagentView[]
  readonly turn: TurnState
}) {
  const subagents = useSubagents()
  const dot = CHAT_DOT[turn]
  // A trail wider than the bar scrolls sideways, never cut; the subagent shown is kept in sight.
  const row = useRef<HTMLElement>(null)
  const edges = useEdges(row)
  const shown = path.at(-1)?.id
  useEffect(() => {
    const node = row.current
    if (node) node.scrollLeft = node.scrollWidth
  }, [shown])
  return (
    <nav
      ref={row}
      className="lx-subagent-trail lx-across"
      aria-label="Where this subagent stands"
      data-fade-start={edges.start || undefined}
      data-fade-end={edges.end || undefined}
    >
      <button type="button" className="lx-link-button lx-subagent-chat" onClick={subagents.close}>
        Chat
        {dot ? <span className="lx-strip-dot" data-phase={dot} aria-hidden="true" /> : null}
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

export function SubagentLayer(props: {
  readonly subagent: SubagentView
  readonly turn: TurnState
}) {
  const { subagent, turn } = props
  const subagents = useSubagents()
  const items = useSubagentItems()
  const still = useReducedMotion() ?? false
  const back = useRef<HTMLButtonElement>(null)
  const path = useMemo(() => subagentPath(subagents.all, subagent.id), [subagents.all, subagent.id])
  const rows = useMemo(() => {
    const own = ownItems(items, subagents.all, subagent.id)
    return toRows(own.items, new Set(subagents.byId.keys()), own.anchors)
  }, [items, subagents.all, subagents.byId, subagent.id])
  // A subagent session's task is its first item; a launched one's is only its call's title.
  const tasked = useMemo(() => {
    const first = items.find((item) => item.subagent === subagent.id)
    return first !== undefined && 'parts' in first
  }, [items, subagent.id])
  const report = useMemo(() => reportOf(items, subagent), [items, subagent])
  const previous = neighbour(subagents.all, subagent.id, -1)
  const next = neighbour(subagents.all, subagent.id, 1)
  const up = path.at(-2)
  const goBack = up ? () => subagents.open(up.id) : subagents.close
  useLayerKeys({
    Escape: goBack,
    ArrowLeft: previous ? () => subagents.open(previous) : null,
    ArrowRight: next ? () => subagents.open(next) : null,
  })
  useEffect(() => back.current?.focus({ preventScroll: true }), [subagent.id])
  return (
    <motion.section
      className="lx-subagent-layer"
      aria-label={`Subagent ${subagentName(subagent)}`}
      initial={still ? { opacity: 0 } : { opacity: 0, x: 12 }}
      animate={{ opacity: 1, x: 0 }}
      transition={MOTION.settle}
    >
      <header className="lx-layer-head lx-subagent-bar">
        <IconButton ref={back} icon="back" label="Back" onClick={goBack} />
        <Trail path={path} turn={turn} />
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
      <div className="lx-layer-body lx-log">
        {subagent.title.trim() && !tasked ? (
          <div className="lx-row lx-subagent-task-row">
            <p className="lx-subagent-given">{subagent.title}</p>
          </div>
        ) : null}
        {rows.length === 0 ? <p className="lx-quiet">No steps yet.</p> : null}
        {rows.map((row) => (
          <RowView key={row.id} row={row} fresh={false} />
        ))}
        {report ? (
          <section className="lx-subagent-report" aria-label="Report">
            <Markdown text={report} />
          </section>
        ) : null}
      </div>
    </motion.section>
  )
}
