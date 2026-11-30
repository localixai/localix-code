//! Agents being made ready. localixd installs the ACP adapter of each agent on the machine's PATH
//! by itself (a fresh machine, a new agent, an upgrade) and tells every step as it moves
//! (`_ai.localix/harnesses/preparing`), then which agents changed (`harnesses/changed`). A chat
//! that could not start for want of an agent shows those steps as one quiet line with a thin bar,
//! and starts by itself as soon as an agent is ready; it never asks the person to retry for that.
//! While a chat runs, the steps are not shown: the agent at work is not the one being installed.

const active = (preparing) => preparing && !preparing.done
const failedSteps = (preparing) => (preparing?.steps || []).filter((step) => step.state === 'failed')
const ready = (harnesses) => (harnesses || []).some((harness) => harness.state === 'ready')
const named = (step) => step.kind === 'registry' ? 'the agents list'
  : step.kind === 'runtime' ? 'Node.js' : step.name || step.harness || 'an agent'

/** What a step is doing, in a few words: "Installing Codex 2.12.1". */
export function stepWords(step) {
  if (step.kind === 'registry') return 'Reading the agents list'
  if (step.kind === 'runtime') return 'Installing Node.js for the agents'
  return `Installing ${named(step)}${step.version ? ` ${step.version}` : ''}`
}

/** The chat's status for `preparing`: the step running and how far all have come, or what failed;
 *  none when nothing is being prepared. */
export function preparingStatus(preparing, retry) {
  const steps = preparing?.steps || []
  if (!steps.length) return null
  const failed = failedSteps(preparing)
  if (preparing.done) {
    if (!failed.length) return null
    const first = failed[0]
    return { icon: 'warn', tone: 'warn', words: `${failed.length > 1 ? 'Some agents' : capital(named(first))} could not be set up.`,
      detail: first.error, actions: retry ? [retry] : [] }
  }
  const ended = steps.filter((step) => step.state === 'done' || step.state === 'failed').length
  const running = steps.find((step) => step.state === 'running') || steps.find((step) => step.state === 'waiting')
  return { icon: 'plug', tone: 'calm', words: 'Getting your agents ready…',
    detail: running ? `${stepWords(running)}${steps.length > 1 ? ` (${Math.min(ended + 1, steps.length)} of ${steps.length})` : ''}.` : undefined,
    progress: { done: ended, total: steps.length }, actions: [] }
}

const capital = (words) => words.charAt(0).toUpperCase() + words.slice(1)

/** The chat's side of it: `read` the daemon's state at a link's start, `waits` when a start failed
 *  for want of an agent, `heard` each notification. `start` is the chat's fresh start. */
export function createAgentsReady({ call, read, patch, start }) {
  // A start failed for want of an agent: the chat waits, and starts once one is ready.
  let waiting = false
  const show = () => {
    const { preparing } = read()
    const status = preparingStatus(preparing, ['Try Again', 'retry', again])
    if (status) patch({ status })
  }
  async function again() {
    try { await call('_ai.localix/harnesses/refresh', {}) } catch { /* the start says why */ }
    waiting = false
    start()
  }
  return {
    /** At a link's start, when no agent is ready yet: whether one is being prepared. The chat
     *  starts meanwhile; a start that failed before the answer is shown the steps once it comes. */
    async read(harnesses) {
      waiting = false
      patch({ preparing: null })
      if (ready(harnesses)) return
      try {
        const result = await call('_ai.localix/harnesses/list', {})
        patch({ preparing: result?.preparing || null })
        if (waiting) show()
      } catch { /* An older daemon prepares nothing. */ }
    },
    /** A start failed; true when it is for want of an agent that is being prepared or may come,
     *  so the chat waits and says so instead of an error. */
    waits() {
      const { preparing, harnesses } = read()
      if (ready(harnesses) && !active(preparing)) return false
      waiting = true
      const told = active(preparing) || failedSteps(preparing).length > 0
      if (told) show()
      return told
    },
    /** A notification of localixd's; true when it was one of these. */
    heard(method, params) {
      if (method === '_ai.localix/harnesses/preparing') {
        patch({ preparing: params })
        if (waiting) show()
        return true
      }
      if (method !== '_ai.localix/harnesses/changed') return false
      const harnesses = params?.harnesses || []
      patch({ harnesses, icons: Object.fromEntries(harnesses.map((harness) => [harness.id, harness.icon])) })
      const { preparing } = read()
      if (waiting && ready(harnesses) && !failedSteps(preparing).length) {
        waiting = false
        patch({ preparing: null })
        start()
      }
      return true
    },
  }
}
