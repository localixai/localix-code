/**
 * The files on their way into this chat's draft: shown by the composer from the moment they are
 * picked, each with how much of it the computer has. Send pressed meanwhile waits for them and
 * goes by itself once every one has arrived; one that failed lets it go, so a message never leaves
 * without a file the person sees missing. A preview outlives the way: the chip the file becomes
 * shows the same picture while the page lives (`previewAt`).
 */
import type { Attaching } from '@localix-code/contracts'
import { useEffect, useMemo, useRef, useState } from 'react'

import { useHost } from '../host.tsx'
import { listenTo } from './signals.ts'

/** The previews of files that arrived, by where they lie on the computer. */
const previews = new Map<string, NonNullable<Attaching['preview']>>()

/** What a file attached from this device looks like, or null. */
export const previewAt = (path: string): Attaching['preview'] => previews.get(path) ?? null

const NONE: readonly Attaching[] = []

export interface OnTheirWay {
  readonly files: readonly Attaching[]
  /** Send was pressed and waits for the files. */
  readonly waiting: boolean
  readonly wait: () => void
  readonly cancel: (id: string) => void
}

/** The files on their way into the draft `key`; `go` sends once those waited for are in it. One
 *  object until something of it changes: the chips' row is not drawn again at each key typed. */
export function useAttaching(key: string, go: () => void): OnTheirWay {
  const host = useHost()
  const [files, setFiles] = useState(NONE)
  const [waited, setWaited] = useState<ReadonlySet<string> | null>(null)
  const arrived = useRef(new Set<string>())
  const latest = useRef(go)
  latest.current = go
  useEffect(
    () =>
      listenTo(host, {
        attaching: (signal) => {
          for (const { path, preview } of signal.files)
            if (path !== null && preview !== null) previews.set(path, preview)
          const mine = signal.files.filter((file) => file.into === undefined || file.into === key)
          setFiles((now) => (mine.length === 0 && now.length === 0 ? now : mine))
        },
        insert: ({ attached }) => {
          if (attached !== undefined) arrived.current.add(attached)
        },
      }),
    [host, key],
  )
  useEffect(() => {
    if (waited === null || files.length > 0) return
    setWaited(null)
    if ([...waited].every((id) => arrived.current.has(id))) latest.current()
  }, [waited, files])
  return useMemo(
    () => ({
      files,
      waiting: waited !== null,
      wait: () => setWaited(new Set(files.map((file) => file.id))),
      cancel: (id) => {
        setWaited((now) => (now === null ? now : new Set([...now].filter((each) => each !== id))))
        host.post({ type: 'attach.cancel', id })
      },
    }),
    [files, waited, host],
  )
}
