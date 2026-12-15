/**
 * The window tool's guide for a browser's hands: the overview, the short commands' table
 * (`short.ts`) and the pages' topic, printed by the `guide` action a topic at a time, and the
 * tool's description, which every call's model reads whole: the overview up to its first example,
 * then a line a topic. The overview is the place's: Chrome's tab beside the chat, Chrome tabs of
 * the agent's own, or the in-app browser's pages in the window beside the chat. Chrome's tabs are
 * named as they are keyed, under `prefix` (`keys.ts`).
 */
import { beside, INSIDE, overview, own, pages, TABS } from './guide-texts.ts'
import type { KeyPrefix } from './keys.ts'
import { commandsGuide } from './short.ts'

/** Where the hands act: beside a chat in Chrome (`w1`), in Chrome tabs of the agent's own, or in
 *  the window's own pages (the in-app browser). */
export type Where = 'beside' | 'own' | 'window'

const OVERVIEWS: Readonly<Record<Where, (prefix: KeyPrefix) => string>> = {
  beside: overview,
  own,
  window: () => INSIDE,
}

/** Whether a picture needs the person on the tab: Chrome draws only the tab in front of its window;
 *  the window's own pages are drawn by the app, in sight or not. */
const SHOT_ON_TAB: Readonly<Record<Where, boolean>> = { beside: true, own: true, window: false }

/** The person's own tabs' topic, beside a chat in Chrome alone. */
const PERSONAL: Readonly<Record<Where, Readonly<Record<string, string>>>> = {
  beside: { tabs: TABS },
  own: {},
  window: {},
}

/** What the description says first after the overview: the tab beside the chat, in Chrome. */
const FIRST: Readonly<Record<Where, (prefix: KeyPrefix) => string>> = {
  beside: (prefix) => `\n\n${beside(prefix)}`,
  own: () => '',
  window: () => '',
}

/** Every topic by name, the overview first; the person's tabs have a topic beside a chat alone. */
const topics = (where: Where, prefix: KeyPrefix): Readonly<Record<string, string>> => ({
  window: OVERVIEWS[where](prefix),
  commands: commandsGuide(prefix),
  pages: pages(SHOT_ON_TAB[where]),
  ...PERSONAL[where],
})

/** The list of every topic but the overview, a line each: its first line. */
function listed(where: Where, prefix: KeyPrefix): string {
  return Object.entries(topics(where, prefix))
    .filter(([name]) => name !== 'window')
    .map(([name, text]) => `\n- ${name}: ${text.split('\n')[0] ?? ''}`)
    .join('')
}

/** The guide on `topic`, or the overview and the topics with none named; Chrome's tabs keyed under
 *  `prefix`. */
export function guide(topic: unknown, where: Where = 'beside', prefix: KeyPrefix = ''): string {
  const name = typeof topic === 'string' && topic.trim() !== '' ? topic.trim() : 'window'
  const all = topics(where, prefix)
  const text = all[name]
  if (text === undefined) {
    throw new Error(`no topic \`${name}\`: the topics are ${Object.keys(all).join(', ')}.`)
  }
  if (name !== 'window') return text
  return `${text}\n\nThe topics, each printed by the \`guide\` action with its \`topic\`:${listed(where, prefix)}`
}

/** The tool's description: the overview up to its first example, then a line a topic; Chrome's
 *  tabs keyed under `prefix`. */
export function description(where: Where, prefix: KeyPrefix = ''): string {
  const whole = OVERVIEWS[where](prefix)
  const lead = (whole.split('```')[0] ?? whole).trimEnd()
  return `${lead}${FIRST[where](prefix)}\n\nThe rest, a topic each, is printed by the \`guide\` action with its \`topic\`; every field says what it does in the schema.${listed(where, prefix)}`
}
