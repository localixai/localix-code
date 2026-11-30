//! A visible reply, plan, or turn boundary ends a run of calls; thoughts fill its timeline.
const same = (a, b) => a.length === b.length && a.every((step, index) => step === b[index])

/** The transcript's entries with each run of calls as one chain. A chain whose steps are the very
 *  entries of one in `previous` is that object again, so a streamed chunk elsewhere redraws none
 *  of the settled chains. */
export function groupActivity(entries, previous = []) {
  const before = new Map(previous.filter((group) => group.kind === 'chain').map((group) => [group.id, group]))
  const groups = []
  let run = []
  let firstCall
  function flush() {
    const prior = firstCall && before.get(firstCall.id)
    if (prior && same(prior.steps, run)) groups.push(prior)
    else if (firstCall) groups.push({ kind: 'chain', id: firstCall.id, steps: run })
    else groups.push(...run.filter((entry) => entry.kind === 'think'))
    firstCall = undefined
    run = []
  }
  for (const entry of entries) {
    if (entry.kind === 'tool') {
      firstCall ??= entry
      run.push(entry)
    } else if (entry.kind === 'think' || (entry.kind === 'say' && !entry.text.trim())) {
      if (entry.text.trim()) run.push(entry)
    } else {
      flush()
      groups.push(entry)
    }
  }
  flush()
  return groups
}

const status = {
  completed: 'done', failed: 'failed', cancelled: 'stopped', denied: 'stopped',
}
export function toolState(tool, running, asking) {
  if (asking) return 'waiting'
  return status[tool.status] || (running ? 'working' : 'stopped')
}

const kinds = {
  read: ['Read', 'file', 'file'], edit: ['Edited', 'edit', 'file'],
  delete: ['Deleted', 'cross', 'file'], move: ['Moved', 'edit', 'file'],
  search: ['Searched', 'search', 'place'], execute: ['Ran', 'run', 'command'],
  fetch: ['Fetched', 'web', 'page'], think: ['Ran', 'tool', 'step'],
}
const kindOf = (tool) => kinds[tool.kind] || ['Ran', 'tool', 'tool']

export function callFace(tool) {
  const input = tool.rawInput || {}
  const path = tool.locations?.[0]?.path || input.file_path || input.path
  const subject = String(input.command || path || input.pattern || input.url || input.query || '')
  const [verb, icon] = kindOf(tool)
  const label = { Edited: 'Edit', Deleted: 'Delete', Moved: 'Move', Searched: 'Search', Ran: 'Run', Fetched: 'Fetch' }
  const title = tool.title && tool.title !== subject && tool.title.length < 48 ? tool.title : label[verb] || verb
  return { title, icon, subject }
}

export function summaryOf(tools) {
  const counts = new Map()
  for (const tool of tools) {
    const [verb, , unit] = kindOf(tool)
    const name = `${verb}|${unit}`
    counts.set(name, (counts.get(name) || 0) + 1)
  }
  return [...counts].map(([name, count]) => {
    const [verb, unit] = name.split('|')
    return `${verb} ${count} ${unit}${count === 1 ? '' : 's'}`
  }).join(', ')
}

export function chainFace(steps, running, latest, askedIds) {
  const calls = steps.filter((step) => step.kind === 'tool').map((step) => step.tool)
  const states = calls.map((call) => toolState(call, running, askedIds.has(call.id)))
  const waiting = states.lastIndexOf('waiting')
  const working = states.lastIndexOf('working')
  const chosen = calls[waiting >= 0 ? waiting : working] || calls.at(-1)
  const single = calls.length === 1
  const live = waiting < 0 && (working >= 0 || latest)
  const face = callFace(chosen)
  return {
    title: live || waiting >= 0 || single ? face.title : summaryOf(calls),
    subject: live || waiting >= 0 || single ? face.subject : '',
    icon: single ? face.icon : 'list',
    state: waiting >= 0 ? 'waiting' : live ? 'working' :
      states.includes('failed') ? 'failed' : states.includes('stopped') ? 'stopped' : 'done',
    elapsed: calls.reduce((sum, call) => sum + (call.took || 0), 0),
    live,
  }
}
