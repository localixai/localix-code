/**
 * A file's change as the ui draws it (`DiffFile`), from its parsed patch: the chat's edits and the
 * Git view's diffs are made here, one way.
 */
import type { DiffFile, DiffOp } from '@localix-code/contracts'
import type { PatchFile } from '@localix-code/patch'
import { parsePatch } from '@localix-code/patch'

export interface DiffPlace {
  readonly path: string
  readonly from: string | null
  readonly op: DiffOp
}

export function diffFileOf(place: DiffPlace, patch: PatchFile | null): DiffFile {
  return {
    ...place,
    added: patch?.added ?? 0,
    removed: patch?.removed ?? 0,
    hunks: (patch?.hunks ?? []).map((hunk) => ({
      header: hunk.header,
      lines: hunk.lines.map((line) => ({
        kind: line.kind,
        text: line.text,
        old: line.old,
        new: line.new,
      })),
    })),
  }
}

/**
 * The change of one file from Git's unified diff for it (`git/diff`), at its path in the project;
 * null when the text shows no change.
 */
export function diffOfText(path: string, text: string): DiffFile | null {
  const patch = parsePatch(text)[0]
  if (patch === undefined) return null
  return diffFileOf(
    { path, from: patch.op === 'modify' ? null : patch.oldPath, op: patch.op },
    patch,
  )
}
