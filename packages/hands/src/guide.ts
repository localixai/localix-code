/**
 * The window tool's guide for a browser's hands: the overview, the short commands' table
 * (`short.ts`) and the pages' topic, printed by the `guide` action a topic at a time, and what the
 * tool's description says of them, which every call's model reads whole: the overview up to its
 * first example, then a line a topic.
 */
import { OVERVIEW, PAGES } from './guide-texts.ts'
import { commandsGuide } from './short.ts'

/** Every topic by name, the overview first. */
const TOPICS: Readonly<Record<string, string>> = {
  window: OVERVIEW,
  commands: commandsGuide(),
  pages: PAGES,
}

/** Every topic but the overview, a line each: its first line. */
const LISTED = Object.entries(TOPICS)
  .filter(([name]) => name !== 'window')
  .map(([name, text]) => `\n- ${name}: ${text.split('\n')[0] ?? ''}`)
  .join('')

/** The guide on `topic`, or the overview and the topics with none named. */
export function guide(topic: unknown): string {
  const name = typeof topic === 'string' && topic.trim() !== '' ? topic.trim() : 'window'
  const text = TOPICS[name]
  if (text === undefined)
    throw new Error(`no topic \`${name}\`: the topics are ${Object.keys(TOPICS).join(', ')}.`)
  if (name !== 'window') return text
  return `${text}\n\nThe topics, each printed by the \`guide\` action with its \`topic\`:${LISTED}`
}

/** The tool's description: the overview up to its first example, then a line a topic. */
export function description(): string {
  const lead = (OVERVIEW.split('```')[0] ?? OVERVIEW).trimEnd()
  return `${lead}\n\nThe rest, a topic each, is printed by the \`guide\` action with its \`topic\`; every field says what it does in the schema.${LISTED}`
}
