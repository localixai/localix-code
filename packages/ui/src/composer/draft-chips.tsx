/**
 * The composer's row of chips over the field: the focused editor offered as implicit context, what
 * the person attached, then the files on their way.
 */
import type { DraftPart, Intent } from '@localix-code/contracts'
import { memo } from 'react'

import { AttachingChip } from './attaching-chip.tsx'
import { ChipRow } from './chip-row.tsx'
import { attachedAlready } from './draft-parts.ts'
import { ImplicitChip, RefChip } from './ref-chip.tsx'
import type { OnTheirWay } from './use-attaching.ts'
import type { Implicit } from './use-implicit.ts'

interface ChipsProps {
  readonly way: OnTheirWay
  readonly implicit: Implicit
  readonly parts: readonly DraftPart[]
  readonly detach: (index: number) => void
  readonly post: (intent: Intent) => void
}

/**
 * The row of chips: the implicit editor first, then what was attached; none when empty. The
 * editor's chip steps aside when the same lines are attached already, so one thing is one chip.
 */
export const DraftChips = memo(function DraftChips({
  way,
  implicit,
  parts,
  detach,
  post,
}: ChipsProps) {
  const editor = attachedAlready(implicit.ref, parts) ? null : implicit.ref
  if (editor === null && parts.length === 0 && way.files.length === 0) return null
  return (
    <ChipRow>
      {editor ? (
        <ImplicitChip
          target={editor}
          included={implicit.included}
          toggle={implicit.toggle}
          post={post}
        />
      ) : null}
      {parts.map((part, index) => (
        // oxlint-disable-next-line react/no-array-index-key
        <RefChip key={index} part={part} post={post} remove={() => detach(index)} />
      ))}
      {way.files.map((file) => (
        <AttachingChip key={file.id} file={file} cancel={() => way.cancel(file.id)} />
      ))}
    </ChipRow>
  )
})
