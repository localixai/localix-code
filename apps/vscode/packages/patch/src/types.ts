/**
 * A unified diff as data: files, each with its hunks, each with its lines numbered on both sides.
 * The shape mirrors the view model's diff (the core maps one onto the other) without depending
 * on it: this workspace depends on nothing.
 */

export const PATCH_LINE_KINDS = ['context', 'added', 'removed'] as const
export type PatchLineKind = (typeof PATCH_LINE_KINDS)[number]

export interface PatchLine {
  readonly kind: PatchLineKind
  readonly text: string
  /** 1-based line numbers in the old and new file; null on the side the line is not in. */
  readonly old: number | null
  readonly new: number | null
}

export interface PatchHunk {
  /** `@@ -a,b +c,d @@ …` as the patch has it. */
  readonly header: string
  readonly oldStart: number
  readonly oldCount: number
  readonly newStart: number
  readonly newCount: number
  readonly lines: readonly PatchLine[]
  /** `\ No newline at end of file` followed the hunk's last line on that side. */
  readonly oldMissingNewline: boolean
  readonly newMissingNewline: boolean
}

export const PATCH_OPS = ['add', 'delete', 'modify', 'move', 'copy'] as const
export type PatchOp = (typeof PATCH_OPS)[number]

export interface PatchFile {
  /** Without `a/`; null for a file that did not exist (`/dev/null`). */
  readonly oldPath: string | null
  /** Without `b/`; null for a file deleted. */
  readonly newPath: string | null
  readonly op: PatchOp
  readonly added: number
  readonly removed: number
  readonly hunks: readonly PatchHunk[]
}
