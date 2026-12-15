/**
 * A file's change as the ui draws it (`DiffFile`), from its parsed patch: the chat's edits, the
 * Git view's diffs and a turn's changes shown from their two texts are made here, one way.
 */
import type { DiffFile, DiffOp } from '@localix-code/contracts'
import type { PatchFile } from '@localix-code/patch'
import { createPatch, parsePatch } from '@localix-code/patch'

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

/** Lines of context around each change of a diff made from two texts, as Git shows one. */
const CONTEXT = 3

/**
 * The change that turns `before` into `after`, at `path`: made with the shared line diff
 * (`createPatch`), an empty side read as the file made or thrown away.
 */
export function diffOfTexts(path: string, before: string, after: string): DiffFile {
  const { patch } = createPatch(path, before, after, CONTEXT)
  const op: DiffOp = before === '' ? 'add' : after === '' ? 'delete' : 'modify'
  return diffFileOf({ path, from: null, op }, parsePatch(patch)[0] ?? null)
}
