/**
 * The window tool's guide in Chrome: the overview, the short commands' table (`short.ts`) and the
 * pages' topic, printed by the `guide` action a topic at a time, and the tool's description, which
 * every call's model reads whole: the overview up to its first example, then a line a topic.
 */
import { BESIDE, OVERVIEW, PAGES } from './guide-texts.ts'
import { commandsGuide } from './short.ts'

/** Every topic by name, the overview first. */
const topics = (): Readonly<Record<string, string>> => ({
  window: OVERVIEW,
  commands: commandsGuide(),
  pages: PAGES,
})

/** The list of every topic but the overview, a line each: its first line. */
function listed(): string {
  return Object.entries(topics())
    .filter(([name]) => name !== 'window')
    .map(([name, text]) => `\n- ${name}: ${text.split('\n')[0] ?? ''}`)
    .join('')
}

/** The guide on `topic`, or the overview and the topics with none named. */
export function guide(topic: unknown): string {
  const name = typeof topic === 'string' && topic.trim() !== '' ? topic.trim() : 'window'
  const text = topics()[name]
  if (text === undefined) {
    throw new Error(`no topic \`${name}\`: the topics are ${Object.keys(topics()).join(', ')}.`)
  }
  if (name !== 'window') return text
  return `${text}\n\nThe topics, each printed by the \`guide\` action with its \`topic\`:${listed()}`
}

/** The tool's description: the overview up to its first example, then a line a topic. */
export function description(beside: boolean): string {
  const lead = (OVERVIEW.split('```')[0] ?? OVERVIEW).trimEnd()
  const first = beside ? `\n\n${BESIDE}` : ''
  return `${lead}${first}\n\nThe rest, a topic each, is printed by the \`guide\` action with its \`topic\`; every field says what it does in the schema.${listed()}`
}
