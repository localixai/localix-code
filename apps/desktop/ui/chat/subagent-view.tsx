//! Subagents on screen. In the conversation one is a row of its own where it began (its launching
//! call, or the moment the daemon said it started): its state, its name, what it was asked, its
//! steps, Background when it runs on; a click opens its own work in place of the chat. The ones
//! still at work are rows of the background strip over the composer (`background-strip.tsx`).
//! Inside one, a trail at the top leads back to the chat (Escape too), and to the ones above it.
import React, { createContext, useContext, useEffect, useMemo } from 'react'
import { Shimmer } from '../shared/motion'
import { IconButton } from '../shared/button'
import { Icon } from './primitives'
import { phaseOf, stepsOf, taskOf, trailOf, type Sub, type Subs } from './subagents'
import type { Entry, Tool } from './transcript'

/** What rows deep in a list read of the session's subagents. */
export interface SubagentsValue {
  readonly subs: Subs
  readonly launches: ReadonlyMap<string, Tool>
  /** Shows a subagent's own work in place of the chat, or the chat again with null. */
  readonly view: (id: string | null) => unknown
  readonly busy: boolean
  /** Shows a chain's steps in place of the chat; none where nothing opens them. */
  readonly openActivity?: ((id: Entry['id'] | null) => unknown) | undefined
}

/** The session's subagents, their launching calls and how to open one, for rows deep in a list. */
export const Subagents = createContext<SubagentsValue>({ subs: {}, launches: new Map(), view: () => {}, busy: false })

const LABEL: Readonly<Record<string, string | undefined>> = { running: 'Working', done: 'Done', failed: 'Failed', stopped: 'Stopped' }

/** The launching calls of marked subagents, by id: the chat's steps and each subagent's own. */
export function useLaunches(entries: readonly Entry[], subs: Subs): ReadonlyMap<string, Tool> {
  return useMemo(() => {
    const calls = new Map<string, Tool>()
    for (const list of [entries, ...Object.values(subs).map((sub) => sub.entries || [])]) {
      for (const entry of list) if (entry.kind === 'tool' && subs[entry.tool.id]) calls.set(entry.tool.id, entry.tool)
    }
    return calls
  }, [entries, subs])
}

function Mark({ phase }: { phase: string }) {
  return <span className={`mark tool-mark ${phase === 'running' ? 'working' : phase}`} title={LABEL[phase]}>
    <Icon name={phase === 'running' ? 'chat' : phase === 'done' ? 'check' : phase === 'failed' ? 'cross' : 'stop'} />
    <span className="lx-screen-reader">{LABEL[phase]}: </span>
  </span>
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
const nameOf = (sub: Sub | undefined) => sub?.name || sub?.kind || 'Subagent'

/** The row subagent `id` is where it began; its click opens the subagent's work. */
export function SubagentRow({ id }: { id: string }) {
  const { subs, launches, view, busy } = useContext(Subagents)
  const sub = subs[id]
  if (!sub) return null
  const tool = launches.get(id)
  const phase = phaseOf(sub, tool, busy)
  const steps = stepsOf(sub)
  const task = taskOf(sub, tool)
  return <button type="button" className="sub-row" onClick={() => view(id)} aria-label={`Open ${nameOf(sub)}: ${task}`}>
    <Mark phase={phase} />
    <span className="what">{phase === 'running' ? <Shimmer>{nameOf(sub)}</Shimmer> : nameOf(sub)}</span>
    {task && <span className="about" title={task}>{task}</span>}
    {sub.background && <span className="sub-tag">Background</span>}
    {steps > 0 && <span className="time">{plural(steps, 'step')}</span>}
    <Icon name="right" className="sub-open" />
  </button>
}

/** Stop for a subagent that offers it: its work ends, the chat's turn goes on. */
function Stop({ sub, stop }: { sub: Sub | undefined; stop: ((id: string) => unknown) | undefined }) {
  if (!sub?.stoppable || !stop) return null
  return <button type="button" className="btn plain ico sub-stop" onClick={() => stop(sub.id)}
    title={`Stop ${nameOf(sub)}`} aria-label={`Stop ${nameOf(sub)}`}><Icon name="stop" /></button>
}

/** The trail at the top of a subagent's work: the chat, each subagent above it, then itself. */
interface TrailProps {
  readonly subs: Subs
  /** The subagent shown. */
  readonly viewing: string
  readonly launches: ReadonlyMap<string, Tool>
  readonly busy: boolean
  readonly view: (id: string | null) => unknown
  readonly stop?: ((id: string) => unknown) | undefined
}

export function SubagentTrail({ subs, viewing, launches, busy, view, stop }: TrailProps) {
  useEffect(() => {
    const back = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      view(subs[viewing]?.parent || null)
    }
    window.addEventListener('keydown', back)
    return () => window.removeEventListener('keydown', back)
  }, [subs, viewing, view])
  const trail = trailOf(subs, viewing)
  const own = trail.at(-1)
  const tool = launches.get(viewing)
  const task = taskOf(own, tool)
  return <nav className="sub-trail" aria-label="Subagent">
    <IconButton className="btn plain ico sub-back" label="Back" title="Back (Escape)"
      onClick={() => view(subs[viewing]?.parent || null)}><Icon name="back" /></IconButton>
    {trail.map((sub, at) => <React.Fragment key={sub.id}>
      {at > 0 && <Icon name="right" className="sub-sep" />}
      {sub === own ? <span className="sub-here" aria-current="page"><Mark phase={phaseOf(sub, tool, busy)} />{nameOf(sub)}</span>
        : <button type="button" className="btn plain" onClick={() => view(sub.id)}>{nameOf(sub)}</button>}
    </React.Fragment>)}
    {task && <span className="sub-task" title={task}>{task}</span>}
    {phaseOf(own, tool, busy) === 'running' && <Stop sub={own} stop={stop} />}
  </nav>
}
