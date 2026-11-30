//! The visible transcript: stable entries, coalesced chunks, and updates that retain their place.
//! The person's message keeps its refs (files, folders, pictures) as parts beside its words.
import { refOf, uniqueRefs } from './prompt-blocks'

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
    turn(text, parts = []) {
      settle()
      planIndex = -1
      return put({ kind: 'turn', text, parts })
    },
    stream(kind, content) {
      // A chat opened again tells the person's refs as blocks of their message: they are parts.
      const ref = kind === 'you' && !Array.isArray(content) && refOf(content)
      if (ref) {
        const prior = read()[streamIndex]
        if (prior?.kind === 'you') put({ ...prior, parts: uniqueRefs([...(prior.parts || []), ref]) }, streamIndex)
        else {
          settle()
          streamIndex = put({ kind, live: true, text: '', parts: [ref] })
        }
        return
      }
      const text = textOf(content)
      if (!text) return
      const prior = read()[streamIndex]
      if (prior?.kind === kind) put({ ...prior, live: true, text: prior.text + text }, streamIndex)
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
    /** A subagent began here: a row of its own where it was heard of (`id`, the chat's key). */
    began(id) {
      settle()
      put({ kind: 'sub', sub: id })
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

/** The newest reading of each agent's plan usage, keyed by the agent. */
export function mergeUsage(current, readings) {
  const usage = { ...current }
  for (const reading of readings) {
    if (typeof reading.harness !== 'string' || !Array.isArray(reading.windows)) continue
    if (!usage[reading.harness] || reading.checkedAt >= usage[reading.harness].checkedAt) usage[reading.harness] = reading
  }
  return usage
}
