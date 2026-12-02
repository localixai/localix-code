//! The Activity view: a chain's steps in place of the chat, as its line is pressed. A trail at the
//! top leads back (Chat, Escape) and says what the chain did; under it every step on one rail,
//! each opening to what it holds (a file's code, a diff, a command's output), a failed one open.
import React, { useEffect, useMemo } from 'react'
import { chainFace, groupActivity, isChain, type Chain } from './activity'
import { IconButton } from '../shared/button'
import { Icon } from './primitives'
import { Steps } from './tool-chain'
import type { Entry } from './transcript'

/** A chain of the chat's entries, as the Activity view shows it. */
type EntryChain = Chain<Entry>

interface TrailProps {
  readonly chain: EntryChain
  readonly running: boolean
  readonly askedIds: ReadonlySet<string>
  readonly close: () => void
}

/** The chain `id` of `entries`, none when it is gone (the chat changed under it). */
export function chainOf(entries: readonly Entry[], id: Entry['id']): EntryChain | null {
  return groupActivity(entries).filter(isChain).find((group) => group.id === id) || null
}

export function ActivityTrail({ chain, running, askedIds, close }: TrailProps) {
  useEffect(() => {
    const back = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      close()
    }
    window.addEventListener('keydown', back)
    return () => window.removeEventListener('keydown', back)
  }, [close])
  const face = chainFace(chain.steps, running, false, askedIds)
  const time = face.elapsed >= 200 ? `${(face.elapsed / 1000).toFixed(1)}s` : ''
  return <nav className="sub-trail" aria-label="Activity">
    <IconButton className="btn plain ico sub-back" label="Back to the Chat" title="Back to the Chat (Escape)"
      onClick={close}><Icon name="back" /></IconButton>
    <span className="sub-here" aria-current="page">Activity</span>
    <span className="sub-task sum" title={face.title}>{face.live ? '' : face.title}</span>
    {face.failed > 0 && <span className="failed-count">{face.failed} failed</span>}
    {time && <span className="sub-time">{time}</span>}
  </nav>
}

export function ActivitySteps({ chain, running, askedIds }: Omit<TrailProps, 'close'>) {
  const steps = useMemo(() => chain.steps, [chain])
  return <div id="scroll"><section id="log" className="activity-log" aria-label="Activity steps">
    <div className="tool"><Steps steps={steps} running={running} askedIds={askedIds} whole /></div>
  </section></div>
}
