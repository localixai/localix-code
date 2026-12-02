/**
 * The intents that carry a draft (`prompt`, and `session.new` with a first prompt), pure over the
 * resolver: each has its chips read and then reaches the core as a `CoreIntent`, strictly in the
 * order they came, so a quick second prompt never overtakes a first whose chips take longer.
 */
import type { CoreIntent, DraftPart, Intent, PromptPart, ViewId } from '@localix-code/contracts'

import type { Log } from './daemon/daemon-process.ts'
import { logFailure } from './safe-log.ts'

export interface ChainPorts {
  readonly resolve: (parts: readonly DraftPart[]) => Promise<readonly PromptPart[]>
  readonly toCore: (view: ViewId, intent: CoreIntent) => void
  readonly log: Log
}

type Drafted = Extract<Intent, { readonly type: 'prompt' | 'session.new' }>

export interface PromptChain {
  prompt(view: ViewId, intent: Extract<Drafted, { readonly type: 'prompt' }>): void
  sessionNew(view: ViewId, intent: Extract<Drafted, { readonly type: 'session.new' }>): void
  /** Settles when everything queued so far has reached the core (for tests). */
  idle(): Promise<void>
}

export function promptChain(ports: ChainPorts): PromptChain {
  let last: Promise<void> = Promise.resolve()
  const enqueue = (work: () => Promise<CoreIntent>, view: ViewId): void => {
    last = last
      .then(async () => ports.toCore(view, await work()))
      .catch(logFailure(ports.log, 'sending the prompt'))
  }
  return {
    prompt: (view, intent) =>
      enqueue(async () => ({ ...intent, parts: await ports.resolve(intent.parts) }), view),
    sessionNew: (view, intent) => {
      const { prompt } = intent
      enqueue(
        async () => ({
          ...intent,
          prompt:
            prompt === null ? null : { key: prompt.key, parts: await ports.resolve(prompt.parts) },
        }),
        view,
      )
    },
    idle: () => last,
  }
}
