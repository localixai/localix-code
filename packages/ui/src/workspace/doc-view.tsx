/**
 * A changed file's diff drawn in the centre, read through the workspace's readers when it comes
 * to the front and again on each change the project tells; and a turn's changes the chat showed,
 * each file under its path (`compares.ts`). A file's own text is the editor's
 * (`editor/file-editor.tsx`).
 */
import type { DiffFile } from '@localix-code/contracts'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import { EnlargingPicture } from '../controls/picture-view.tsx'
import { SkeletonRows } from '../controls/skeleton.tsx'
import { DiffHunks } from '../files/diff-hunks.tsx'
import { MachineWait } from '../home/machine-wait.tsx'
import { LruMap } from '../lib/lru.ts'
import { keyIn } from '../lib/project-key.ts'
import { compareOf } from './compares.ts'
import { imageOf } from './images.ts'
import type { WorkspaceReaders } from './readers.ts'

/** A diff read: Git's, none (the file is as committed again), or a read that failed. */
type DiffRead = { readonly diff: DiffFile | null } | { readonly failed: string }

/** Bounded stale-while-revalidate cache of file diffs and scroll offsets across tab switches, by
 *  the file's key in its project (`keyIn`): the same folder on another computer has its own. */
const diffCache = new LruMap<string, DiffRead>(12)
const diffScroll = new LruMap<string, number>(12)

/** What `read` answers for `key`, starting from cache when warm so tab switches never flash. */
function useCachedDiff(read: () => Promise<DiffRead>, key: string, when: unknown): DiffRead | null {
  const [value, setValue] = useState<{ readonly key: string; readonly value: DiffRead } | null>(
    () => {
      const warm = diffCache.get(key)
      return warm ? { key, value: warm } : null
    },
  )
  const latest = useRef(read)
  latest.current = read
  useEffect(() => {
    let live = true
    const warm = diffCache.get(key)
    // The diff it already shows is no change: the same state draws nothing again.
    if (warm)
      setValue((now) => (now?.key === key && now.value === warm ? now : { key, value: warm }))
    void latest.current().then((next) => {
      if (!live) return
      if (!('failed' in next)) diffCache.set(key, next)
      setValue({ key, value: next })
    })
    return () => {
      live = false
    }
  }, [key, when])
  if (value?.key === key) return value.value
  return diffCache.peek(key) ?? null
}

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
  const cacheKey = keyIn(readers.files, path)
  const scroller = useRef<HTMLDivElement>(null)
  const read = useCachedDiff(
    () =>
      readers.diff(path).then(
        (diff) => ({ diff }),
        (error: unknown) => ({ failed: error instanceof Error ? error.message : String(error) }),
      ),
    cacheKey,
    props.changed,
  )
  useLayoutEffect(() => {
    const node = scroller.current
    const top = diffScroll.get(cacheKey)
    if (node && top !== undefined) node.scrollTop = top
  }, [cacheKey, read !== null])
  const note = read === null ? null : diffNote(read)
  return (
    <div
      ref={scroller}
      className="lx-diff-doc"
      onScroll={(event) => diffScroll.set(cacheKey, event.currentTarget.scrollTop)}
    >
      {read === null ? (
        <MachineWait>
          <div className="lx-diff-doc-pad">
            <SkeletonRows count={8} />
          </div>
        </MachineWait>
      ) : null}
      {note !== null ? <p className="lx-diff-doc-note">{note}</p> : null}
      {read !== null && 'diff' in read && read.diff !== null && note === null ? (
        <DiffHunks file={read.diff} whole />
      ) : null}
    </div>
  )
}

/** An image opened from a chat chip (draft or sent), drawn with the media viewer's own look. */
export function ImageDoc(props: { readonly id: string }) {
  const image = imageOf(props.id)
  const [failed, setFailed] = useState(false)
  const name = image?.name ?? 'Image'
  return (
    <div className="lx-media" data-kind="picture">
      {image === null ? (
        <p className="lx-media-note">This image is shown from the chat: open it there again.</p>
      ) : failed ? (
        <p className="lx-media-note">This picture cannot be shown here.</p>
      ) : (
        <EnlargingPicture
          className="lx-media-picture"
          src={`data:${image.mime};base64,${image.data}`}
          alt={name}
          onError={() => setFailed(true)}
        />
      )}
    </div>
  )
}

/** A turn's changes, each file under its path; a tab kept past the visit that held them says so. */
export function CompareDoc(props: { readonly id: string }) {
  const files = compareOf(props.id)
  return (
    <div className="lx-diff-doc">
      {files === null ? (
        <p className="lx-diff-doc-note">
          These changes are shown from the chat: open them there again.
        </p>
      ) : (
        files.map((file) => (
          <section key={file.path} aria-label={file.path} className="lx-diff-doc-section">
            <h3 className="lx-diff-doc-title" title={file.path}>
              {file.path}
            </h3>
            {file.hunks.length === 0 ? (
              <p className="lx-diff-doc-note">No changes in this file.</p>
            ) : (
              <DiffHunks file={file} whole />
            )}
          </section>
        ))
      )}
    </div>
  )
}
