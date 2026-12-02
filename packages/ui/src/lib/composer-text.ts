/**
 * The composer's text, read at the caret: whether the person is typing a mention (`@que`) or a
 * command (`/com` at the start), the commands that match what they typed, and the text after a
 * pick replaced the typed token (a command) or took it away (a mention, which becomes a chip). Pure, so the popup's whole logic is tested without a page.
 */
import type { CommandView } from '@localix-code/contracts'

const TRIGGERS = ['mention', 'command'] as const
export type TriggerKind = (typeof TRIGGERS)[number]

export interface Trigger {
  readonly trigger: TriggerKind
  /** What follows the `@` or `/`, up to the caret. */
  readonly query: string
  /** Where the token starts (at its `@` or `/`) and ends (the caret). */
  readonly start: number
  readonly end: number
}

const SPACE = /\s/

/** The token the caret is at the end of, from the last whitespace before it. */
function tokenAt(text: string, caret: number): { start: number; token: string } {
  let start = caret
  while (start > 0 && !SPACE.test(text[start - 1] ?? '')) start--
  return { start, token: text.slice(start, caret) }
}

/**
 * The popup the caret asks for: `@…` anywhere after a space or at the start, `/…` only as the
 * text's first token (an agent's commands start a message). Null for plain typing.
 */
export function findTrigger(text: string, caret: number): Trigger | null {
  const { start, token } = tokenAt(text, caret)
  if (token.startsWith('@')) return { trigger: 'mention', query: token.slice(1), start, end: caret }
  if (token.startsWith('/') && text.slice(0, start).trim() === '') {
    return { trigger: 'command', query: token.slice(1), start, end: caret }
  }
  return null
}

/**
 * The commands for a query, best first: names that start with it, then names that hold it, then
 * descriptions that hold it. An empty query lists all in their order.
 */
export function filterCommands(
  commands: readonly CommandView[],
  query: string,
): readonly CommandView[] {
  const q = query.toLowerCase()
  if (q === '') return commands
  const score = (command: CommandView): number => {
    const name = command.name.toLowerCase()
    if (name.startsWith(q)) return 0
    if (name.includes(q)) return 1
    return command.description.toLowerCase().includes(q) ? 2 : 3
  }
  return commands
    .map((command, index) => ({ command, index, score: score(command) }))
    .filter((entry) => entry.score < 3)
    .toSorted((a, b) => a.score - b.score || a.index - b.index)
    .map((entry) => entry.command)
}

export interface Edit {
  readonly text: string
  readonly caret: number
}

/** The text with `start…end` replaced by `insert`, and the caret just after it. */
function replaceRange(text: string, start: number, end: number, insert: string): Edit {
  return { text: text.slice(0, start) + insert + text.slice(end), caret: start + insert.length }
}

/** The text after a command was picked for a `/` token: `/name ` and the caret after it. */
export function pickCommand(text: string, trigger: Trigger, command: CommandView): Edit {
  return replaceRange(text, trigger.start, trigger.end, `/${command.name} `)
}

/**
 * The text after a mention was accepted as a chip: the typed `@query` is gone, and so is one space
 * that would be left doubled where it stood.
 */
export function dropToken(text: string, trigger: Trigger): Edit {
  const before = text.slice(0, trigger.start)
  const after = text.slice(trigger.end)
  const join = before.endsWith(' ') && after.startsWith(' ') ? after.slice(1) : after
  return { text: before + join, caret: before.length }
}

/** `@` written at the caret, after a space when the caret follows a word, to open the popup. */
export function withMention(text: string, caret: number): Edit {
  const before = text.slice(0, caret)
  const token = before === '' || /\s$/.test(before) ? '@' : ' @'
  return { text: before + token + text.slice(caret), caret: caret + token.length }
}

/** `/` written at the start of the text (before what is there, a space between), to open the commands. */
export function withCommand(text: string): Edit {
  if (/^\/(?:\s|$)/.test(text)) return { text, caret: 1 }
  const rest = text.trimStart()
  return { text: rest === '' ? '/' : `/ ${rest}`, caret: 1 }
}

/**
 * The typed `/command` at the start of the text, when it names one of the agent's commands: the
 * range the field paints as the editor's chat paints a command. Null for anything else.
 */
export function slashToken(
  text: string,
  commands: readonly CommandView[],
): { readonly start: number; readonly end: number } | null {
  const match = /^(\s*)\/(\S+)/.exec(text)
  if (!match) return null
  const lead = match[1]?.length ?? 0
  const name = match[2] ?? ''
  if (!commands.some((command) => command.name === name)) return null
  return { start: lead, end: lead + 1 + name.length }
}

/** The text with the typed `@query` back to a bare `@`, the caret after it: a level was opened. */
export function bareToken(text: string, trigger: Trigger): Edit {
  return replaceRange(text, trigger.start, trigger.end, '@')
}
