/**
 * The agent compacted its context: a divider across the transcript, "Context compacted" (with a
 * shimmer while the summary is written), that opens to the summary it wrote.
 */
import type { CompactionItem } from '@localix-code/contracts'
import { memo } from 'react'

import { Fold } from '../../controls/fold.tsx'
import { Icon } from '../../icons/icon.tsx'
import { ShimmerText } from '../../motion/shimmer-text.tsx'
import { Markdown } from './markdown.tsx'

export const Compaction = memo(function Compaction({ item }: { readonly item: CompactionItem }) {
  const summary = (
    <>
      <Icon name="compact" className="lx-fold-mark" />
      {item.streaming ? (
        <ShimmerText>Compacting context</ShimmerText>
      ) : (
        <span>Context compacted</span>
      )}
    </>
  )
  return (
    <Fold className="lx-compaction" summary={summary} still={item.markdown.trim() === ''}>
      <div className="lx-compaction-body">
        <Markdown text={item.markdown} streaming={item.streaming} />
      </div>
    </Fold>
  )
})
