/**
 * Whether a press is meant for what stands there: what comes up by itself where a field or another button was takes none in its first
 * moment, since one already on its way was meant for that.
 */
import { useCallback, useRef } from 'react'

/** How long a question stands before an answer to it is heard, in ms: a press that was on its way must not let the agent act. */
export const MEANT_AFTER = 450

/** `of` names what stands there; the answer is no while that has only just taken the place of another. `isNew`: what is first there has come up by itself too. */
export function useMeant(of: string, isNew = false): () => boolean {
  const stands = useRef({ of: isNew ? null : of, since: Number.NEGATIVE_INFINITY })
  if (stands.current.of !== of) stands.current = { of, since: performance.now() }
  return useCallback(() => performance.now() - stands.current.since >= MEANT_AFTER, [])
}
