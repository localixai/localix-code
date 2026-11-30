//! What runs in the background of the chat's session, as rows over the composer: the session's
//! own background work as localixd tells it (`_ai.localix/session/state`, ACP's `state_update`: a
//! command left running, a watch or another call that goes on, a detached subagent), and the
//! subagents at work, or done with a command of their own still running (their `work`). Each row
//! says what it is as its call does; a subagent opens its own work, a call the chain it is in. A
//! state is a snapshot: the next one replaces it, so work that ended leaves. No I/O.
import { groupActivity } from './activity'
import { phaseOf, taskOf } from './subagents'

/** The method localixd tells a session's state and background work by. */
export const STATE = '_ai.localix/session/state'

/** `states` with the snapshot `params` says kept for its session; `states` itself when it says
 *  none. A state that lists no `background` says nothing of it (the agent did not report it, not
 *  that nothing runs): what was last known stays. */
export function keepState(states, params) {
  if (typeof params?.sessionId !== 'string') return states
  const background = Array.isArray(params.background) ? params.background
    : states[params.sessionId]?.background || []
  return { ...states, [params.sessionId]: { state: params.state || null, background } }
}

const toolsOf = (entries) => new Map((entries || []).filter((entry) => entry.kind === 'tool')
  .map((entry) => [entry.tool.id, entry.tool]))

const line = (text) => String(text || '').trim().split('\n')[0]
/** A call's command, on one line. */
const commandOf = (tool) => line(tool?.rawInput?.command)
/** What a call is for, in words: its description, else a title that is not just its command or
 *  its tool's bare name. */
function wordsOf(tool) {
  const said = line(tool?.rawInput?.description)
  if (said) return said
  const title = line(tool?.title)
  return title && title !== commandOf(tool) && !['Terminal', 'Bash', 'Monitor'].includes(title) ? title : ''
}

/** The chain call `id` is a step of, by its first call's id (what Activity opens). */
function chainOf(entries, id) {
  const chain = groupActivity(entries).find((group) => group.kind === 'chain'
    && group.steps.some((step) => step.kind === 'tool' && step.tool.id === id))
  return chain?.id || null
}

/** How much of a subagent's own work runs on in the background: as its update said it, or its
 *  own session's state. */
const subWork = (sub, states) => (sub.work?.length ? sub.work : states?.[sub.id]?.background || []).length

const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`

/** The rows of session `session`'s background work, subagents first. */
export function workOf({ session, states, subs, launches, entries, busy }) {
  const background = states?.[session]?.background || []
  const listed = new Set(background.filter((item) => item.type === 'subagent').map((item) => item.sessionId))
  const rows = []
  for (const sub of Object.values(subs || {})) {
    const running = phaseOf(sub, launches.get(sub.id), busy) === 'running'
    const work = subWork(sub, states)
    if (!running && !work && !listed.has(sub.id)) continue
    listed.delete(sub.id)
    // Done with its turn while its own commands run on: what runs is counted beside what it was asked.
    rows.push({ key: `sub:${sub.id}`, kind: 'subagent', label: sub.name || sub.kind || 'Subagent', sub: sub.id,
      detail: taskOf(sub, launches.get(sub.id)), meta: !running && work ? plural(work, 'command') : '',
      stoppable: Boolean(sub.stoppable) })
  }
  for (const id of listed) rows.push({ key: `sub:${id}`, kind: 'subagent', label: 'Subagent', sub: null, detail: '', meta: '' })
  const tools = toolsOf(entries)
  for (const [at, item] of background.entries()) {
    if (item.type === 'terminal' || item.type === 'tool_call') {
      const id = item.terminalId || item.toolCallId
      const tool = tools.get(id)
      // Named by what it is for, its command beside in the code font; a bare command is its name.
      const [words, command] = [wordsOf(tool), commandOf(tool)]
      rows.push({ key: `${item.type}:${id}`, kind: item.type === 'terminal' ? 'command' : 'watch',
        label: words || command || (item.type === 'terminal' ? 'Command' : 'Background call'),
        code: !words && Boolean(command), detail: words ? command : '', detailCode: Boolean(words && command),
        meta: '', chain: tool ? chainOf(entries, id) : null })
    } else if (item.type !== 'subagent') {
      rows.push({ key: `other:${at}`, kind: 'other', label: 'Background work', detail: '', meta: '', chain: null })
    }
  }
  return rows
}
