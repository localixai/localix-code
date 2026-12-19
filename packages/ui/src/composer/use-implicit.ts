/**
 * The focused editor, else what the host says the chat sits beside (a browser's tab, the board's
 * open card, the session's terminal), offered as implicit context: the ref it would attach (the
 * selection, else the file; else the host's), whether this prompt takes it, and the toggle. Taking it is the default; leaving it out lasts until the editor, its selection or the
 * thing beside the chat changes, or the prompt is sent. Off when the person's
 * setting is.
 */
import type { ActiveEditor, ContextRef } from '@localix-code/contracts'
import { useCallback, useEffect, useMemo, useState } from 'react'

import { useHost } from '../host.tsx'
import { refKey } from './draft-parts.ts'
import { implicitRef } from './ref-face.ts'
import { listenTo } from './signals.ts'

export interface Implicit {
  readonly ref: ContextRef | null
  readonly included: boolean
  readonly toggle: () => void
  /** After a send: the next prompt offers the editor again. */
  readonly reset: () => void
}

export function useImplicit(enabled: boolean): Implicit {
  const host = useHost()
  const [editor, setEditor] = useState<ActiveEditor | null>(null)
  const [sight, setSight] = useState<ContextRef | null>(null)
  const [leftOut, setLeftOut] = useState<string | null>(null)
  useEffect(
    () =>
      listenTo(host, {
        editor: (signal) => setEditor(signal.editor),
        sight: (signal) => setSight(signal.sight),
      }),
    [host],
  )
  const ref = useMemo(() => (enabled ? implicitRef(editor, sight) : null), [enabled, editor, sight])
  const key = ref ? refKey(ref) : null
  const included = key !== null && leftOut !== key
  const toggle = useCallback(() => setLeftOut((now) => (now === key ? null : key)), [key])
  const reset = useCallback(() => setLeftOut(null), [])
  return useMemo(() => ({ ref, included, toggle, reset }), [ref, included, toggle, reset])
}
