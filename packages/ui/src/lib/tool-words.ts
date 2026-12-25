/**
 * The words a call's line is made of: what the agent says a command is for, what a search looked
 * for, a server's tool as a person would name it, a file by its folder and name, and whether a line
 * of output says anything at all. Pure; `tool-face.ts` puts them together.
 */
import type { ToolItem } from '@localix-code/contracts'

import { basename, dirname } from './paths.ts'
import { inputCommand, inputWord } from './tool-input.ts'

/** The longest purpose that is still a name for the line; a longer one is an explanation. */
const LONGEST_PURPOSE = 120

/** What the agent says a command is for ("Run the tests"), when it says it in a few words. */
export function toolPurpose(tool: ToolItem): string | null {
  const runs = tool.tool === 'execute' || inputCommand(tool.input) !== null
  const words = runs ? (inputWord(tool.input, ['description'])?.trim() ?? '') : ''
  return words === '' || words.includes('\n') || words.length > LONGEST_PURPOSE ? null : words
}

/** Whether what a call is about is code (a command, a pattern), and so set in its face; a file, a
 *  page or a server is a name. */
export const subjectIsCode = (tool: ToolItem): boolean =>
  tool.tool === 'execute' || searchedFor(tool) !== null || inputCommand(tool.input) !== null

/** What a search looked for: its pattern or its words, never the folder it looked in. */
export function searchedFor(tool: ToolItem): string | null {
  return tool.tool === 'search' ? inputWord(tool.input, ['pattern', 'query', 'regex']) : null
}

/** The ways a harness writes a server's tool: `mcp__tracker__create_issue`, `tracker: create_issue`. */
const SERVER_TOOLS: readonly RegExp[] = [
  /^mcp__(.+?)__(.+)$/,
  /^([\w.-]+): ([a-z0-9]+(?:[_-][a-z0-9]+)+)$/i,
]

/** A server's tool as a person names it: `Create issue`, of `tracker`. */
export function serverTool(
  title: string,
): { readonly name: string; readonly server: string } | null {
  for (const written of SERVER_TOOLS) {
    const [, server, tool] = written.exec(title.trim()) ?? []
    if (!server || !tool) continue
    // A server a person's account gave the agent carries the account's kind before its name.
    const owner = server.replace(/^claude_ai_/, '').replaceAll('_', ' ')
    return { name: spoken(tool.replace(/[_-]+/g, ' ').trim()), server: owner }
  }
  return null
}

/** Words written as a person writes them: only the first with a capital, none of them shouted. */
function spoken(words: string): string {
  const quiet = /[a-z]/.test(words) ? words : words.toLowerCase()
  return quiet.charAt(0).toUpperCase() + quiet.slice(1)
}

/** A harness's own tool by its name (`ToolSearch`) as words; a title that is words already, or a
 *  name of one word or a brand's (`GitHub`), as it is. */
export function plainTitle(title: string): string {
  if (!/^(?:[A-Z][a-z]+){2,}$/.test(title) || BRANDS.has(title)) return title
  return spoken(title.replace(/(?<=[a-z])(?=[A-Z])/g, ' ').toLowerCase())
}

/** Names of two words written as one, which stay so. */
const BRANDS: ReadonlySet<string> = new Set([
  'GitHub',
  'GitLab',
  'YouTube',
  'LinkedIn',
  'PowerShell',
])

/** A path by its last folder and its name: enough to tell a file, and never cut on a phone. */
export function shortPath(path: string): string {
  const folder = basename(dirname(path))
  return folder === '' || folder === path ? path : `${folder}/${basename(path)}`
}

/** Whether a line of output says anything: a rule of dashes or an empty line does not. */
export const saysSomething = (line: string): boolean => /[\p{L}\p{N}]/u.test(line)
