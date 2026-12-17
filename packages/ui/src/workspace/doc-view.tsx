/**
 * A changed file's diff drawn in the centre, read through the workspace's readers when it comes
 * to the front and again on each change the project tells; and a turn's changes the chat showed,
 * each file under its path (`compares.ts`). A file's own text is the editor's
 * (`editor/file-editor.tsx`).
 */
import type { DiffFile } from '@localix-code/contracts'
import { useEffect, useRef, useState } from 'react'

import { SkeletonRows } from '../controls/skeleton.tsx'
import { DiffHunks } from '../files/diff-hunks.tsx'
import { compareOf } from './compares.ts'
import type { WorkspaceReaders } from './readers.ts'
import { MachineWait } from '../home/machine-wait.tsx'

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

function diffNote(read: DiffRead): string | null {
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
  // While Git is read, the text's lines wait as the editor's do.
  const note = read === null ? null : diffNote(read)
  return (
    <div className="absolute inset-0 overflow-auto px-3 py-3">
      {read === null ? (
        <MachineWait>
          <SkeletonRows count={8} />
        </MachineWait>
      ) : null}
      {note !== null ? <p className="text-sm text-text-faint">{note}</p> : null}
      {read !== null && 'diff' in read && read.diff !== null && note === null ? (
        <DiffHunks file={read.diff} whole />
      ) : null}
    </div>
  )
}

/** A turn's changes, each file under its path; a tab kept past the visit that held them says so. */
export function CompareDoc(props: { readonly id: string }) {
  const files = compareOf(props.id)
  return (
    <div className="absolute inset-0 overflow-auto px-3 py-3">
      {files === null ? (
        <p className="text-sm text-text-faint">
          These changes are shown from the chat: open them there again.
        </p>
      ) : (
        files.map((file) => (
          <section key={file.path} aria-label={file.path} className="mb-4">
            <h3 className="mb-1 truncate text-xs font-medium text-text-soft" title={file.path}>
              {file.path}
            </h3>
            {file.hunks.length === 0 ? (
              <p className="text-sm text-text-faint">No changes in this file.</p>
            ) : (
              <DiffHunks file={file} whole />
            )}
          </section>
        ))
      )}
    </div>
  )
}
