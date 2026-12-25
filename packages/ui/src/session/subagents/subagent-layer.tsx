/**
 * One subagent's own conversation in the chat's place. Its head is the chat's top line (a host's
 * corner gives way to it, `styles/history.css`), the head every layer over the chat has: Back (to
 * the subagent above, or the chat) and the path "Chat › explore › …" (`controls/crumb-path.tsx`),
 * whose steps go up (the chat's carries a dot while its turn runs, a warning tone while it waits
 * on the person), then how it stands (its phase, time and steps) and the previous and next subagent
 * of the session (also ← and →). On a phone the window's top line is that head
 * (`home/ground-page.tsx`): Back, its name over how it stands, and a press on the name turns to
 * another subagent. Then the task it was given, as the message that started it, its steps
 * drawn as the chat draws its own (the subagents it launched as cards), and its report as its
 * answer once it is done. The composer under it gives way to the subagent's foot
 * (`dock/subagent-foot.tsx`). Escape goes up a level, unless the key belongs to the composer (a
 * question there takes Escape as its refusal).
 */
import type { SubagentView, TurnState } from '@localix-code/contracts'
import { motion, useReducedMotion } from 'motion/react'
import type { RefObject } from 'react'
import { useEffect, useMemo, useRef } from 'react'

import { IconButton } from '../../controls/button.tsx'
import { CrumbPath } from '../../controls/crumb-path.tsx'
import type { CrumbStep } from '../../controls/crumb-path.tsx'
import { useGroundPage } from '../../home/ground-page.tsx'
import { agentTree, stepCount } from '../../lib/agent-tree.ts'
import { toRows } from '../../lib/rows.ts'
import {
  neighbour,
  ownItems,
  PHASES,
  reportOf,
  subagentName,
  subagentPath,
} from '../../lib/subagents.ts'
import { MOTION } from '../../motion/transitions.ts'
import { useSlots } from '../../slots.tsx'
import { Markdown } from '../items/markdown.tsx'
import { RowView } from '../row-view.tsx'
import { PhaseMark, SubagentFacts } from './subagent-card.tsx'
import { useSubagentItems, useSubagents } from './subagents-context.tsx'
import type { Subagents } from './subagents-context.tsx'

/** A key pressed while typing, or in the composer, belongs there. */
const theirs = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) ||
    target.closest('.lx-composer') !== null)

function noLayer(): void {}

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

/** Where the subagent stands: the chat (its dot while its turn runs or waits), then each
 *  subagent down to this one. */
function trail(path: readonly SubagentView[], turn: TurnState, subagents: Subagents): CrumbStep[] {
  const dot = CHAT_DOT[turn]
  const chat: CrumbStep = {
    key: 'chat',
    label: (
      <>
        Chat
        {dot ? <span className="lx-strip-dot" data-phase={dot} aria-hidden="true" /> : null}
      </>
    ),
    go: subagents.close,
    name: 'Chat',
  }
  return [
    chat,
    ...path.map((one, index) => ({
      key: one.id,
      label: subagentName(one),
      go: index === path.length - 1 ? null : () => subagents.open(one.id),
    })),
  ]
}

/**
 * The ways out of a layer: up a level (Escape, the head's Back, and a host's own Back, such as the
 * phone's system key, told through `Slots.useLayer`), and across to the previous and next
 * subagent (← and →). The layer is keyed by its subagent, so each level is its own entry in a
 * host's stack, and going down then up leaves none behind. Opened, the head's Back takes the
 * keyboard, so Return and Space go up and Tab walks its path.
 */
function useWays(
  id: string,
  path: readonly SubagentView[],
  subagents: Subagents,
  head: RefObject<HTMLElement | null>,
) {
  const previous = neighbour(subagents.all, id, -1)
  const next = neighbour(subagents.all, id, 1)
  const up = path.at(-2)
  const goBack = up ? () => subagents.open(up.id) : subagents.close
  const useLayer = useSlots().useLayer ?? noLayer
  useLayer(true, goBack)
  useLayerKeys({
    Escape: goBack,
    ArrowLeft: previous ? () => subagents.open(previous) : null,
    ArrowRight: next ? () => subagents.open(next) : null,
  })
  useEffect(() => head.current?.querySelector('button')?.focus({ preventScroll: true }), [id])
  return { previous, next, goBack }
}

/** The head as a phone's top line carries it: the name, how it stands, and the session's other
 *  subagents to turn to. Made anew only as what it says changes, never on each streamed word. */
function useLineHead(subagent: SubagentView, steps: number, goBack: () => void): boolean {
  const { all, open } = useSubagents()
  const back = useRef(goBack)
  back.current = goBack
  const page = useMemo(
    () => ({
      title: subagentName(subagent),
      place: <SubagentFacts subagent={subagent} steps={steps} />,
      back: () => back.current(),
      others:
        all.length < 2
          ? undefined
          : {
              label: 'Subagents',
              entries: agentTree(all).map(({ subagent: one }) => ({
                id: one.id,
                label: subagentName(one),
                detail: PHASES[one.phase].words,
                // Its phase is said in words beside it.
                lead: (
                  <span aria-hidden="true">
                    <PhaseMark subagent={one} />
                  </span>
                ),
                checked: one.id === subagent.id,
              })),
              pick: open,
            },
    }),
    [subagent, steps, all, open],
  )
  return useGroundPage(page)
}

export function SubagentLayer(props: {
  readonly subagent: SubagentView
  readonly turn: TurnState
}) {
  const { subagent, turn } = props
  const subagents = useSubagents()
  const items = useSubagentItems()
  const still = useReducedMotion() ?? false
  const head = useRef<HTMLElement>(null)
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
  const { previous, next, goBack } = useWays(subagent.id, path, subagents, head)
  const steps = useMemo(() => stepCount(items, subagent.id), [items, subagent.id])
  const lined = useLineHead(subagent, steps, goBack)
  return (
    <motion.section
      className="lx-subagent-layer"
      aria-label={`Subagent ${subagentName(subagent)}`}
      initial={still ? { opacity: 0 } : { opacity: 0, x: 12 }}
      animate={{ opacity: 1, x: 0 }}
      transition={MOTION.settle}
    >
      {lined ? null : (
        <header ref={head} className="lx-header">
          <CrumbPath
            steps={trail(path, turn, subagents)}
            back={goBack}
            label="Where this subagent stands"
            end={
              <>
                <SubagentFacts subagent={subagent} steps={steps} />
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
              </>
            }
          />
        </header>
      )}
      <div className="lx-layer-body">
        <div className="lx-log">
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
      </div>
    </motion.section>
  )
}
