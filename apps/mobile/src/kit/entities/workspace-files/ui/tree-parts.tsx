/**
 * A tree's parts: the indent, the guides and the chevron.
 *
 * Taken from Localix Remote's web client (`apps/web/src/entities/workspace-files/ui/tree-parts.tsx`), so the phone has Remote's own
 * touch behaviour and look.
 */
import { ChevronRight } from 'lucide-react'
import { COLLAPSIBLE_MOTION } from '../../../shared/lib/motion.ts'
import { ROW } from '../../../shared/lib/kit.ts'
import { cn } from '../../../shared/lib/utils.ts'

const INDENT = 12
const BASE = 8
/**
 * Files have no chevron, so they shift right by its width and gap (14 - 2 + 6): their icon lines
 * up with a folder's.
 */
const CHEVRON = 18

/**
 * The parts of a tree row the Files tree and the Git panel's changes share: the indent, the
 * guides and the chevron. A tree's host takes the `files-tree` class (`tree.css`): its row
 * height, 24px with a mouse and 44px for a finger (C3), and its guides' colour.
 */
export const TREE_CLASS = 'files-tree'

/**
 * A tree row's tint, from the kit's row recipes: a pill inset by 4px on both sides (`mx-1`, so
 * the guides stay under their chevrons), tinted when pointed at or holding focus, the chosen one
 * filled. A row's own text colour comes with it.
 */
export const TREE_ROW = {
  base: cn(ROW.base, 'mx-1 text-text-soft hover:text-foreground'),
  hover: cn(ROW.hover, ROW.within),
  chosen: ROW.chosen,
} as const

/** Left padding of a row: `depth * 12 + 8`, files `+ 18`. */
export function rowIndent(depth: number, file: boolean): number {
  return depth * INDENT + BASE + (file ? CHEVRON : 0)
}

/** One vertical guide per level above, centred under that level's chevron. */
export function Guides({ depth }: { depth: number }) {
  if (depth === 0) return null
  return (
    <>
      {Array.from({ length: depth }, (_, level) => (
        <span
          key={level}
          aria-hidden="true"
          className="tree-guide"
          style={{ left: level * INDENT + BASE + 7 }}
        />
      ))}
    </>
  )
}

/** A folder's chevron: it turns down while the folder is open. */
export function Chevron({ open }: { open: boolean }) {
  return (
    <ChevronRight
      aria-hidden="true"
      className={cn(
        '-mr-0.5 size-3.5 shrink-0 text-text-faint group-hover:text-text-soft',
        COLLAPSIBLE_MOTION.chevron,
        open && 'rotate-90',
      )}
    />
  )
}
