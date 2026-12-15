/**
 * The window tool's guide in Chrome: the overview, the short commands' table (`short.ts`) and the
 * pages' topic, printed by the `guide` action a topic at a time, and the tool's description, which
 * every call's model reads whole: the overview up to its first example, then a line a topic.
 */
import { BESIDE, OVERVIEW, OWN, PAGES, TABS } from './guide-texts.ts'
import { commandsGuide } from './short.ts'

/** Every topic by name, the overview first: beside a chat's tab, or in tabs of the agent's own,
 *  where the person's tabs are out of reach and have no topic. */
const topics = (beside: boolean): Readonly<Record<string, string>> => ({
  window: beside ? OVERVIEW : OWN,
  commands: commandsGuide(),
  pages: PAGES,
  ...(beside ? { tabs: TABS } : {}),
})

/** The list of every topic but the overview, a line each: its first line. */
function listed(beside: boolean): string {
  return Object.entries(topics(beside))
    .filter(([name]) => name !== 'window')
    .map(([name, text]) => `\n- ${name}: ${text.split('\n')[0] ?? ''}`)
    .join('')
}

/** The guide on `topic`, or the overview and the topics with none named. */
export function guide(topic: unknown, beside = true): string {
  const name = typeof topic === 'string' && topic.trim() !== '' ? topic.trim() : 'window'
  const all = topics(beside)
  const text = all[name]
  if (text === undefined) {
    throw new Error(`no topic \`${name}\`: the topics are ${Object.keys(all).join(', ')}.`)
  }
  if (name !== 'window') return text
  return `${text}\n\nThe topics, each printed by the \`guide\` action with its \`topic\`:${listed(beside)}`
}

/** The tool's description: the overview up to its first example, then a line a topic. */
export function description(beside: boolean): string {
  const overview = beside ? OVERVIEW : OWN
  const lead = (overview.split('```')[0] ?? overview).trimEnd()
  const first = beside ? `\n\n${BESIDE}` : ''
  return `${lead}${first}\n\nThe rest, a topic each, is printed by the \`guide\` action with its \`topic\`; every field says what it does in the schema.${listed(beside)}`
}
