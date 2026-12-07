/**
 * Where Sign In takes the person for an agent that names a way to sign in (`signable`): the model
 * picker of the composer under it, where the agent's one sign-in is drawn; with no composer, the
 * agents panel, where there is one. Null for an agent that names none: there is nowhere to go from here.
 */
import { useComposerNow } from '../../composer/composer-handle.tsx'
import { useShowAgents } from '../../home/history.tsx'

export function useSignIn(signable: boolean): (() => void) | null {
  const showAgents = useShowAgents()
  const composer = useComposerNow()
  if (!signable) return null
  return () => {
    const shown = composer()
    if (shown) shown.model()
    else showAgents?.()
  }
}
