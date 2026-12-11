/**
 * A changed file's diff drawn in the centre, read through the workspace's readers when it comes
 * to the front and again on each change the project tells. A file's own text is the editor's
 * (`editor/file-editor.tsx`).
 */
import type { DiffFile } from '@localix-code/contracts'
import { useEffect, useRef, useState } from 'react'

import { DiffHunks } from '../files/diff-hunks.tsx'
import type { WorkspaceReaders } from './readers.ts'

/** What `read` answers for `key`, read again when `key` or `when` changes; null while it reads. */
function useRead<T>(read: () => Promise<T>, key: string, when: unknown): T | null {
  const [value, setValue] = useState<{ readonly key: string; readonly value: T } | null>(null)
  // The reader is made anew each draw; what it reads is named by `key`, so the latest one is used.
  const latest = useRef(read)
  latest.current = read
  useEffect(() => {
    let live = true
    void latest.current().then((next) => {
      if (live) setValue({ key, value: next })
    })
    return () => {
      live = false
    }
  }, [key, when])
  return value?.key === key ? value.value : null
}

/** A diff read: Git's, none (the file is as committed again), or a read that failed. */
type DiffRead = { readonly diff: DiffFile | null } | { readonly failed: string }

function diffNote(read: DiffRead | null): string | null {
  if (read === null) return 'Loading…'
  if ('failed' in read) return `This change could not be read: ${read.failed}`
  if (read.diff === null || read.diff.hunks.length === 0) return 'No changes left in this file.'
  return null
}

export function DiffDoc(props: {
  readonly readers: WorkspaceReaders
  readonly path: string
  readonly changed: unknown
}) {
  const { readers, path } = props
  const read = useRead<DiffRead>(
    () =>
      readers.diff(path).then(
        (diff) => ({ diff }),
        (error: unknown) => ({ failed: error instanceof Error ? error.message : String(error) }),
      ),
    path,
    props.changed,
  )
  const note = diffNote(read)
  return (
    <div className="absolute inset-0 overflow-auto px-3 py-3">
      {note !== null ? <p className="text-sm text-text-faint">{note}</p> : null}
      {read !== null && 'diff' in read && read.diff !== null && note === null ? (
        <DiffHunks file={read.diff} />
      ) : null}
    </div>
  )
}
