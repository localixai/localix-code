//! Agents being made ready. localixd installs the ACP adapter of each agent on the machine's PATH
//! by itself (a fresh machine, a new agent, an upgrade) and tells every step as it moves
//! (`_ai.localix/harnesses/preparing`), then which agents changed (`harnesses/changed`). A chat
//! that could not start for want of an agent shows those steps as one quiet line with a thin bar,
//! and starts by itself as soon as an agent is ready; it never asks the person to retry for that.
//! While a chat runs, the steps are not shown: the agent at work is not the one being installed.
//! A daemon without the extension (another ACP agent) prepares nothing.
import type {
  HarnessesChangedNotification,
  HarnessesPreparingNotification,
  HarnessSummary,
  LocalixApi,
} from '@localix-ai/localixd-sdk'

type Preparing = HarnessesPreparingNotification
type Step = Preparing['steps'][number]
/** An agent as `initialize` and `harnesses/*` say it: what the chat reads of it. */
type Harness = Pick<HarnessSummary, 'id' | 'state' | 'icon'>
type Action = readonly [string, string, () => unknown]

const active = (preparing: Preparing | null) => !!preparing && !preparing.done
const failedSteps = (preparing: Preparing | null) => (preparing?.steps || []).filter((step) => step.state === 'failed')
const ready = (harnesses: readonly Harness[] | null | undefined) =>
  (harnesses || []).some((harness) => harness.state === 'ready')
const named = (step: Step) => step.kind === 'registry' ? 'the agents list'
  : step.kind === 'runtime' ? 'Node.js' : step.name || step.harness || 'an agent'

/** What a step is doing, in a few words: "Installing Codex 2.12.1". */
export function stepWords(step: Step): string {
  if (step.kind === 'registry') return 'Reading the agents list'
  if (step.kind === 'runtime') return 'Installing Node.js for the agents'
  return `Installing ${named(step)}${step.version ? ` ${step.version}` : ''}`
}

/** The chat's status for `preparing`: the step running and how far all have come, or what failed;
 *  none when nothing is being prepared. */
export function preparingStatus(preparing: Preparing | null, retry?: Action) {
  const steps = preparing?.steps || []
  if (!preparing || !steps.length) return null
  const failed = failedSteps(preparing)
  if (preparing.done) {
    const first = failed[0]
    if (!first) return null
    return { icon: 'warn', tone: 'warn', words: `${failed.length > 1 ? 'Some agents' : capital(named(first))} could not be set up.`,
      detail: first.error, actions: retry ? [retry] : [] }
  }
  const ended = steps.filter((step) => step.state === 'done' || step.state === 'failed').length
  const running = steps.find((step) => step.state === 'running') || steps.find((step) => step.state === 'waiting')
  return { icon: 'plug', tone: 'calm', words: 'Getting your agents ready…',
    detail: running ? `${stepWords(running)}${steps.length > 1 ? ` (${Math.min(ended + 1, steps.length)} of ${steps.length})` : ''}.` : undefined,
    progress: { done: ended, total: steps.length }, actions: [] }
}

const capital = (words: string) => words.charAt(0).toUpperCase() + words.slice(1)

/** What the agents' readiness reads of the chat and changes in it. */
interface Chat {
  readonly preparing: Preparing | null
  readonly harnesses: readonly Harness[]
}

interface Given {
  /** The daemon's extension on the link, or null without one. */
  readonly localix: () => LocalixApi | null
  readonly read: () => Chat
  readonly patch: (change: Record<string, unknown>) => void
  /** The chat's fresh start. */
  readonly start: () => unknown
}

/** The chat's side of it: `read` the daemon's state at a link's start, `waits` when a start failed
 *  for want of an agent, and each notification (`preparing`, `changed`). */
export function createAgentsReady({ localix, read, patch, start }: Given) {
  // A start failed for want of an agent: the chat waits, and starts once one is ready.
  let waiting = false
  const show = () => {
    const status = preparingStatus(read().preparing, ['Try Again', 'retry', again])
    if (status) patch({ status })
  }
  async function again() {
    try { await localix()?.request('_ai.localix/harnesses/refresh', {}) } catch { /* the start says why */ }
    waiting = false
    start()
  }
  return {
    /** At a link's start, when no agent is ready yet: whether one is being prepared. The chat
     *  starts meanwhile; a start that failed before the answer is shown the steps once it comes. */
    async read(harnesses: readonly Harness[]) {
      waiting = false
      patch({ preparing: null })
      const api = localix()
      if (ready(harnesses) || !api) return
      try {
        const result = await api.request('_ai.localix/harnesses/list', {})
        patch({ preparing: result.preparing || null })
        if (waiting) show()
      } catch { /* The list says nothing of what is prepared: nothing is shown. */ }
    },
    /** A start failed; true when it is for want of an agent that is being prepared or may come,
     *  so the chat waits and says so instead of an error. */
    waits(): boolean {
      const { preparing, harnesses } = read()
      if (ready(harnesses) && !active(preparing)) return false
      waiting = true
      const told = active(preparing) || failedSteps(preparing).length > 0
      if (told) show()
      return told
    },
    /** `_ai.localix/harnesses/preparing`: every step and where it stands. */
    preparing(params: Preparing) {
      patch({ preparing: params })
      if (waiting) show()
    },
    /** `_ai.localix/harnesses/changed`: every agent, and a wait that ends once one is ready. */
    changed(params: HarnessesChangedNotification) {
      const harnesses = params.harnesses
      patch({ harnesses, icons: Object.fromEntries(harnesses.map((harness) => [harness.id, harness.icon])) })
      if (waiting && ready(harnesses) && !failedSteps(read().preparing).length) {
        waiting = false
        patch({ preparing: null })
        start()
      }
    },
  }
}
