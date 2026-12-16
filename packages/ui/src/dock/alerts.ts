/**
 * Where what is said over the composer comes from, first that has something: the agent wants a
 * sign-in (read from its state, `view.agents.signedIn`, so it is offered before anything is sent
 * and goes by itself once the agent says it is signed in), the page's own (a chat that did not
 * start), the chat's live failure (Retry when its message can be sent again), a plan limit near
 * (Details, and × until the figure changes). Each decides its words, its tone and its action; the
 * line draws them alike (`alert-line.tsx`).
 */
import type {
  HarnessId,
  HarnessView,
  Item,
  PlanUsage,
  SessionId,
  SignInState,
} from '@localix-code/contracts'
import type { Level } from '@localix-code/view'
import { level, warningWindow, warningWords } from '@localix-code/view'
import { useState } from 'react'

import { useShowUsage } from '../home/history.tsx'
import { useHost } from '../host.tsx'
import { liveError } from '../lib/live-error.ts'
import { newPromptKey } from '../lib/prompt-key.ts'
import { useSignIn } from '../session/items/use-sign-in.ts'
import type { Alert, AlertTone } from './alert.ts'

/** Which sign-in states the composer offers a sign-in for. */
const OFFERS: { readonly [S in SignInState]: boolean } = {
  authenticated: false,
  unauthenticated: true,
  not_required: false,
  unknown: false,
}

/** A plan window's tone over the composer: the error's from 95 %. */
const PLAN_TONE: { readonly [L in Level]: AlertTone } = {
  normal: 'warning',
  warning: 'warning',
  error: 'error',
}

export interface AlertInputs {
  /** The agent the composer talks to. */
  readonly harness: { readonly id: HarnessId; readonly name: string } | null
  readonly harnesses: readonly HarnessView[]
  readonly signedIn: Readonly<Record<HarnessId, SignInState>>
  /** The chat whose failure may be live, with its own items; null for a new chat. */
  readonly chat: { readonly id: SessionId; readonly items: readonly Item[] } | null
  /** No turn runs and nothing asks. */
  readonly idle: boolean
  readonly limits: readonly PlanUsage[]
  /** The page's own, said before a failure. */
  readonly page: Alert | null
}

function useSignInAlert(inputs: AlertInputs): Alert | null {
  const { harness, harnesses, signedIn } = inputs
  const signable = harnesses.some((each) => each.id === harness?.id && each.signIn.length > 0)
  const signIn = useSignIn(signable)
  const state = harness ? signedIn[harness.id] : undefined
  if (!harness || state === undefined || !OFFERS[state]) return null
  return {
    tone: 'offer',
    icon: 'shield',
    text: `${harness.name} is not signed in`,
    aside: signIn ? null : 'sign in where it runs',
    action: signIn ? { label: 'Sign In', run: signIn } : null,
    hide: null,
  }
}

function useFailureAlert(inputs: AlertInputs): Alert | null {
  const host = useHost()
  const failure = inputs.chat ? liveError(inputs.chat.items, inputs.idle) : null
  const chat = inputs.chat
  if (!failure || !chat) return null
  const again = failure.retry !== null && failure.retry.length > 0
  return {
    tone: 'error',
    icon: 'warn',
    text: failure.text,
    aside: null,
    action: again
      ? {
          label: 'Retry',
          run: () => {
            const key = newPromptKey()
            if (key) host.post({ type: 'prompt.retry', session: chat.id, key })
          },
        }
      : null,
    hide: null,
  }
}

function usePlanAlert(limits: readonly PlanUsage[]): Alert | null {
  const [hidden, setHidden] = useState<string | null>(null)
  const showUsage = useShowUsage()
  const plan = limits[0] ?? null
  // A window past its own reset warns of nothing: its figure is from before.
  const window = warningWindow(plan, Date.now())
  if (!plan || !window) return null
  const figure = `${plan.harness}:${window.id}:${Math.round(window.percent)}`
  if (hidden === figure) return null
  const words = warningWords(window)
  return {
    tone: PLAN_TONE[level(window.percent)],
    icon: 'clock',
    text: words.title,
    aside: words.resets ?? null,
    action: showUsage ? { label: 'Details', run: showUsage } : null,
    hide: () => setHidden(figure),
  }
}

/** What the composer says over itself now; null for nothing. */
export function useAlert(inputs: AlertInputs): Alert | null {
  const signIn = useSignInAlert(inputs)
  const failure = useFailureAlert(inputs)
  const plan = usePlanAlert(inputs.limits)
  return signIn ?? inputs.page ?? failure ?? plan
}
