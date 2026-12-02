/**
 * The agent thinking: a quiet italic line, "Thinking 12s" shimmering while it streams (the time
 * counts live) and "Thought for 12s" once done, that opens on a dashed rail to the thought itself.
 * It opens by itself while streaming when the person's setting says so.
 */
import type { ThoughtItem } from '@localix-code/contracts'
import { memo } from 'react'

import { Fold } from '../../controls/fold.tsx'
import { Icon } from '../../icons/icon.tsx'
import { duration } from '../../lib/time.ts'
import { ShimmerText } from '../../motion/shimmer-text.tsx'
import { useClock } from '../../motion/use-clock.ts'
import { useSessionScope } from '../session-context.tsx'
import { Markdown } from './markdown.tsx'

function Elapsed({ item }: { readonly item: ThoughtItem }) {
  const now = useClock(item.streaming && item.startedAt !== null)
  if (item.startedAt === null) return null
  const end = item.endedAt ?? (item.streaming ? now : null)
  if (end === null) return null
  const span = duration(end - item.startedAt)
  return <span className="lx-thought-time">{item.streaming ? span : `for ${span}`}</span>
}

export const Thought = memo(function Thought({ item }: { readonly item: ThoughtItem }) {
  const scope = useSessionScope()
  const summary = (
    <>
      <Icon name="think" className="lx-fold-mark" />
      {item.streaming ? <ShimmerText>Thinking</ShimmerText> : <span>Thought</span>}
      <Elapsed item={item} />
    </>
  )
  return (
    <Fold
      className="lx-thought"
      summary={summary}
      initialOpen={item.streaming && scope.showThoughts}
    >
      <div className="lx-thought-body">
        <Markdown text={item.markdown.trim()} streaming={item.streaming} />
      </div>
    </Fold>
  )
})
