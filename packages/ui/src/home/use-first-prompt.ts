/**
 * A new chat's first prompt. Sending it asks the host for a session with that prompt
 * (`session.new` with `prompt`); the core starts the session, sends the prompt and answers
 * `launch` with the prompt's key, then routes the page to the session. While it waits the text
 * and chips stay in the composer, which cannot send; when it fails they stay too, with the reason
 * and a Retry, said over the composer; when the agent only wanted a sign-in there is no failure
 * to say (the offer comes from its state). Success clears the draft, as the route takes the page
 * to the new chat, and the window gives that chat what the new work session had open
 * (`workspace/new-work.ts`).
 */
import type { DraftPart, HarnessId, PromptKey } from '@localix-code/contracts'
import { useCallback, useEffect, useRef, useState } from 'react'

import { EMPTY_DRAFT, useHost } from '../host.tsx'
import { useNewWork } from '../workspace/new-work.ts'
import { newPromptKey } from '../lib/prompt-key.ts'
import { carryMac } from '../wing/mac-chats.ts'

interface Launching {
  readonly key: PromptKey
  readonly parts: readonly DraftPart[]
}

export interface FirstPrompt {
  /** The prompt waiting for its session, or null. */
  readonly waiting: Launching | null
  /** Why the last try failed, or null; null too when the agent only wanted a sign-in. */
  readonly error: string | null
  /** Bumped when the composer must read the draft again (after a send put it back). */
  readonly generation: number
  readonly send: (key: PromptKey, parts: readonly DraftPart[]) => void
  readonly retry: () => void
}

export function useFirstPrompt(
  draftKey: string,
  target: { readonly harness: HarnessId | null; readonly cwd: string | null },
): FirstPrompt {
  const host = useHost()
  const newWork = useNewWork()
  const [waiting, setWaiting] = useState<Launching | null>(null)
  const [failed, setFailed] = useState<{
    parts: readonly DraftPart[]
    error: string | null
  } | null>(null)
  const [generation, setGeneration] = useState(0)
  const pending = useRef<Launching | null>(null)
  const { harness, cwd } = target

  const send = useCallback(
    (key: PromptKey, parts: readonly DraftPart[]) => {
      // The composer clears its draft right after this post; once it has, its draft as it was
      // (the implicit editor not made a chip) is put back and read again, so the words stay.
      const before = host.readDraft(draftKey)
      queueMicrotask(() => {
        host.writeDraft(draftKey, before)
        setGeneration((value) => value + 1)
      })
      pending.current = { key, parts }
      setWaiting(pending.current)
      setFailed(null)
      host.post({ type: 'session.new', harness, cwd, prompt: { key, parts }, model: null })
    },
    [host, draftKey, harness, cwd],
  )

  useEffect(
    () =>
      host.listen((signal) => {
        const kept = pending.current
        if (!('error' in signal) || !kept || signal.key !== kept.key) return
        pending.current = null
        setWaiting(null)
        if (signal.error === null) {
          host.writeDraft(draftKey, EMPTY_DRAFT)
          // The work session it was is the chat's now: what it had open goes with it.
          if (signal.session !== null) {
            carryMac(draftKey, signal.session)
            newWork?.launched(signal.session)
          }
        } else setFailed({ parts: kept.parts, error: signal.signIn ? null : signal.error })
      }),
    [host, draftKey, newWork],
  )

  // Leaving while it waits (the route came first): the chat has the words now, not the draft.
  useEffect(
    () => () => {
      if (pending.current) host.writeDraft(draftKey, EMPTY_DRAFT)
    },
    [host, draftKey],
  )

  const retry = useCallback(() => {
    if (failed) send(newPromptKey(), failed.parts)
  }, [failed, send])

  return { waiting, error: failed?.error ?? null, generation, send, retry }
}
