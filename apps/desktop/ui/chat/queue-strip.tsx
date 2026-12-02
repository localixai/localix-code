//! The messages waiting for the agent's turn to end, one quiet row each above the composer: its
//! first line, or the names of what it carries when it has no words. With two or more, the first
//! row offers to merge them all into one message, for the person who would rather send them so.
import React from 'react'
import { IconButton } from '../shared/button'
import { Icon } from './primitives'
import { refFace } from './prompt-blocks'
import type { Queued } from './queue'

interface QueueProps {
  readonly queue: readonly Queued[]
  readonly paused: boolean
  readonly edit: (id: number) => unknown
  readonly remove: (id: number) => unknown
  readonly sendNow: (id: number) => unknown
  /** Merges every queued message into one; none where that is not offered. */
  readonly merge?: (() => unknown) | undefined
  readonly resume: () => unknown
}

const lineOf = (item: Queued) => item.text.trim().split('\n')[0] ||
  (item.refs || []).map((ref) => { const face = refFace(ref); return face.name + face.rest }).join(', ')

export function Queue({ queue, paused, edit, remove, sendNow, merge, resume }: QueueProps) {
  if (!queue.length) return null
  return <div id="queue" role="group" aria-label="Queued Messages">
    {paused && <div className="queue-paused" role="status">
      <span>Paused</span>
      <button type="button" className="btn" onClick={resume}>Resume</button>
    </div>}
    <ol>{queue.map((item, index) => <li className="queued" key={item.id}>
      <span className="text" title={item.text || lineOf(item)}>{lineOf(item)}</span>
      {index === 0 && queue.length > 1 && merge && <IconButton label="Merge into One Message"
        title={`Merge the ${queue.length} messages into one`} onClick={merge}><Icon name="merge" /></IconButton>}
      {index === 0 && <IconButton label="Send Now" title="Send now"
        onClick={() => sendNow(item.id)}><Icon name="send" /></IconButton>}
      <IconButton label="Edit" title="Edit message" onClick={() => edit(item.id)}>
        <Icon name="edit" /></IconButton>
      <IconButton label="Remove" title="Remove from the queue" onClick={() => remove(item.id)}>
        <Icon name="cross" /></IconButton>
    </li>)}</ol>
  </div>
}
