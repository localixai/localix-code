/**
 * Where what is said over the composer comes from, first that has something: the agent wants a
 * sign-in, or one is under way (read from its state, `view.agents.signedIn` and `busy`, so it is
 * offered before anything is sent, never worded by a refusal of what was sent meanwhile, and goes
 * by itself once the agent says it is signed in; a failure of an agent whose sign-in is not known
 * asks it how it stands), the page's own (a chat that did not
 * start), the chat's live failure (Retry when its message can be sent again), a plan limit near
 * (Details, and × until the figure changes), an update of the app that waits for the person (`update-alert.ts`). Each decides its words, its tone and its action; the
 * line draws them alike (`alert-line.tsx`).
 */
import type {
  AgentAction,
  AgentsView,
  HarnessId,
  HarnessView,
  Item,
  PlanUsage,
  SessionId,
  SignInState,
} from '@localix-code/contracts'
import type { Level } from '@localix-code/view'
import { level, warningWindow, warningWords } from '@localix-code/view'
import { useEffect, useRef, useState } from 'react'

import { useShowUsage } from '../home/history.tsx'
import { useHost } from '../host.tsx'
import { liveError } from '../lib/live-error.ts'
import { newPromptKey } from '../lib/prompt-key.ts'
import { useSignIn } from '../session/items/use-sign-in.ts'
import { useSlots } from '../slots.tsx'
import type { Alert, AlertTone } from './alert.ts'
import { useUpdateAlert } from './update-alert.ts'

/** What an agent's own change says of its sign-in: one under way. */
const SIGNING: { readonly [A in AgentAction]: boolean } = {
  add: false,
  remove: false,
  signin: true,
  signout: false,
}

/** Which sign-in states the page does not know an agent's sign-in by: a failure then asks. */
const UNKNOWN: { readonly [S in SignInState]: boolean } = {
  authenticated: false,
  unauthenticated: false,
  not_required: false,
  unknown: true,
}

/** Said while the agent's sign-in is under way, as its row says it. */
const FINISHING = 'Waiting for you to finish there…'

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
  /** What is being done to each agent (`AgentsView.busy`): a sign-in under way is said as such. */
  readonly busy?: AgentsView['busy']
  /** The chat whose failure may be live, with its own items; null for a new chat. */
  readonly chat: { readonly id: SessionId; readonly items: readonly Item[] } | null
  /** No turn runs and nothing asks. */
  readonly idle: boolean
  readonly limits: readonly PlanUsage[]
  /** The page's own, said before a failure. */
  readonly page: Alert | null
}

/** The agent's sign-in as the page holds it, never as a refusal words it: not signed in, or
 *  signing in (the sign-in alert says either before anything else); else none. */
function useSignInAlert(inputs: AlertInputs): Alert | null {
  const { harness, harnesses, signedIn } = inputs
  const signable = harnesses.some((each) => each.id === harness?.id && each.signIn.length > 0)
  const signIn = useSignIn(signable)
  const state = harness ? signedIn[harness.id] : undefined
  const doing = harness ? inputs.busy?.[harness.id] : undefined
  const signing = doing !== undefined && SIGNING[doing]
  if (!harness || (!signing && (state === undefined || !OFFERS[state]))) return null
  const aside = signing ? FINISHING : signIn ? null : 'sign in where it runs'
  return {
    tone: 'offer',
    icon: 'shield',
    text: `${harness.name} is not signed in`,
    aside,
    action: signIn && !signing ? { label: 'Sign In', run: signIn } : null,
    hide: null,
  }
}

/** A failure of an agent whose sign-in the page does not know: the agent is asked how it stands
 *  (`agent.check`), once for each failure, so a sign-in it needs is said from its state. */
function useAskOnFailure(inputs: AlertInputs, failed: Alert | null): void {
  const host = useHost()
  const asked = useRef<string | null>(null)
  const harnessId = inputs.harness?.id ?? null
  // Only an agent that signs in at all can need one.
  const signs =
    harnessId !== null &&
    inputs.harnesses.some((each) => each.id === harnessId && each.signIn.length > 0)
  const unknown = harnessId !== null && UNKNOWN[inputs.signedIn[harnessId] ?? 'unknown']
  const key =
    harnessId !== null && signs && unknown && failed ? `${harnessId}|${failed.text}` : null
  useEffect(() => {
    if (key === null || harnessId === null || asked.current === key) return
    asked.current = key
    host.post({ type: 'agent.check', id: harnessId })
  }, [key, harnessId, host])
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
          run: () => host.post({ type: 'prompt.retry', session: chat.id, key: newPromptKey() }),
        }
      : null,
    hide: null,
  }
}

function usePlanAlert(limits: readonly PlanUsage[]): Alert | null {
  const [hidden, setHidden] = useState<string | null>(null)
  const showUsage = useShowUsage()
  const { small } = useSlots()
  const plan = limits[0] ?? null
  // A window past its own reset warns of nothing: its figure is from before.
  const window = warningWindow(plan, Date.now())
  if (!plan || !window) return null
  // A small window over another app says what stops the person, not what may later.
  if (small && window.percent < 100) return null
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
  useAskOnFailure(inputs, inputs.page ?? failure)
  // What stops this chat is before the app's own news.
  const update = useUpdateAlert()
  return signIn ?? inputs.page ?? failure ?? plan ?? update
}
