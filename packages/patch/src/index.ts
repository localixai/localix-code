/**
 * Unified diffs, sans I/O: parsed into files, hunks and numbered lines, and applied to a text
 * forward or in reverse, so a tool's change can be shown before or after it lands.
 */
export { applyForward, applyReverse, invert, MAX_OFFSET } from './apply.ts'
export { parsePatch } from './parse.ts'
export type { PatchFile, PatchHunk, PatchLine, PatchLineKind, PatchOp } from './types.ts'
export { PATCH_LINE_KINDS, PATCH_OPS } from './types.ts'
