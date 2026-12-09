/**
 * The `@` list's path when it is below the top, in the suggest widget's quiet style: Back, then
 * "@ › Git › Commits", each step above a button back to its level, the last one bright. It is the
 * ui's one path (`controls/crumb-path.tsx`) at its small size.
 */
import type { Crumb } from '@localix-code/contracts'

import { CrumbPath } from '../controls/crumb-path.tsx'
import type { CrumbStep } from '../controls/crumb-path.tsx'

export interface MentionCrumbsProps {
  readonly crumbs: readonly Crumb[]
  readonly jump: (scope: string | null) => void
}

export function MentionCrumbs({ crumbs, jump }: MentionCrumbsProps) {
  if (crumbs.length === 0) return null
  const steps: CrumbStep[] = [
    { key: '@', label: '@', go: () => jump(null) },
    ...crumbs.map((crumb, index) => ({
      key: crumb.scope ?? String(index),
      label: crumb.label,
      go: index === crumbs.length - 1 ? null : () => jump(crumb.scope),
    })),
  ]
  return (
    <div className="lx-sw-crumbs">
      <CrumbPath
        steps={steps}
        back={() => jump(crumbs.at(-2)?.scope ?? null)}
        label="Context level"
        size="small"
      />
    </div>
  )
}
