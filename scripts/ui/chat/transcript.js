//! The visible transcript: stable entries, coalesced chunks, and updates that retain their place.
export function textOf(content) {
  if (!content) return ''
  if (Array.isArray(content)) return content.map(textOf).join('')
  switch (content.type) {
    case 'text': return content.text || ''
    case 'content': return textOf(content.content)
    case 'resource_link': return `[${content.name || content.uri}]`
    case 'resource': return content.resource?.text || ''
    case 'image': return '[image]'
    default: return ''
  }
}

export function createTranscript(read, write) {
  let nextId = 1
  let streamIndex = -1
  let planIndex = -1
  const tools = new Map()
  const put = (entry, index = read().length) => {
    const entries = read().slice()
    entries[index] = { id: entries[index]?.id ?? nextId++, ...entry }
    write(entries)
    return index
  }
  function settle() {
    if (streamIndex < 0) return
    const index = streamIndex
    streamIndex = -1
    put({ ...read()[index], live: false }, index)
  }
  return {
    clear() {
      streamIndex = planIndex = -1
      tools.clear()
    },
    settle,
    turn(text) {
      settle()
      planIndex = -1
      return put({ kind: 'turn', text })
    },
    stream(kind, content) {
      const text = textOf(content)
      if (!text) return
      const prior = read()[streamIndex]
      if (prior?.kind === kind) put({ kind, live: true, text: prior.text + text }, streamIndex)
      else {
        settle()
        streamIndex = put({ kind, live: true, text })
      }
    },
    tool(update) {
      const index = tools.get(update.toolCallId)
      if (index === undefined) settle()
      const prior = read()[index]?.tool
      const tool = { ...prior, id: update.toolCallId, started: prior?.started ?? Date.now() }
      for (const name of ['kind', 'title', 'status', 'rawInput', 'rawOutput', 'locations', 'content']) {
        if (update[name] != null) tool[name] = update[name]
      }
      if (['completed', 'failed'].includes(tool.status)) tool.took ??= Date.now() - tool.started
      tools.set(update.toolCallId, put({ kind: 'tool', tool }, index))
    },
    plan(entries = []) {
      if (planIndex < 0) settle()
      planIndex = put({ kind: 'plan', entries: entries || [] }, planIndex < 0 ? undefined : planIndex)
    },
    ended(label, detail, retry) {
      settle()
      put({ kind: 'end', label, detail, retry })
    },
  }
}

const counts = ['totalTokens', 'inputTokens', 'cachedReadTokens', 'cachedWriteTokens',
  'outputTokens', 'thoughtTokens']

export function countTokens(current, usage) {
  if (!usage) return current
  const sum = { ...current }
  for (const key of counts) {
    if (typeof usage[key] === 'number') sum[key] = (sum[key] || 0) + usage[key]
  }
  return sum
}
