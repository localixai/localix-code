/**
 * The pure half of the tools the editor offers the agent through its MCP server: their names and
 * input schemas, where a symbol sits on a line, the input of a tool that takes a position,
 * locations written as `path:line:col  text` lines, the tools other extensions declare, and a
 * tool result's parts as text.
 */
import type { ToolInfo } from '@localix-code/runtime'

const POSITION = {
  type: 'object',
  properties: {
    path: { type: 'string', description: 'The file, relative to the workspace or absolute' },
    line: { type: 'integer', minimum: 1, description: 'The line the symbol is on, from 1' },
    symbol: { type: 'string', description: 'The identifier on that line' },
  },
  required: ['path', 'line', 'symbol'],
} as const

/** The tools of this window, as `tools/list` names them. */
export const EDITOR_TOOLS: readonly ToolInfo[] = [
  {
    name: 'problems',
    description:
      'The errors and warnings VS Code shows now (language servers, linters), for one file or ' +
      'the whole workspace. Fresher than a build: read it after an edit.',
    inputSchema: {
      type: 'object',
      properties: { path: { type: 'string', description: 'One file; leave out for all' } },
    },
  },
  {
    name: 'definition',
    description: 'Where a symbol is defined, by the language server: exact, unlike a text search.',
    inputSchema: POSITION,
  },
  {
    name: 'references',
    description:
      'Every place a symbol is used, by the language server: the call sites to change before ' +
      'renaming or changing a signature. As complete as the project the server knows: a file ' +
      'outside it (no tsconfig, say) is not searched.',
    inputSchema: POSITION,
  },
  {
    name: 'hover',
    description: "A symbol's type and documentation, as the editor shows them on hover.",
    inputSchema: POSITION,
  },
  {
    name: 'symbols',
    description: 'Functions, classes, types and constants in the workspace whose name matches.',
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string', description: 'Part of the name' } },
      required: ['query'],
    },
  },
]

const OURS = new Set(EDITOR_TOOLS.map((t) => t.name))

const isWordChar = (ch: string | undefined): boolean => ch !== undefined && /[\w$]/u.test(ch)

/** The 0-based column of `symbol` as a whole word on `text`, or null. */
export function columnOf(text: string, symbol: string): number | null {
  if (symbol.length === 0) return null
  let from = text.indexOf(symbol)
  while (from !== -1) {
    if (!isWordChar(text[from - 1]) && !isWordChar(text[from + symbol.length])) return from
    from = text.indexOf(symbol, from + 1)
  }
  return null
}

export interface PositionInput {
  readonly path: string
  /** 0-based. */
  readonly line: number
  readonly symbol: string
}

/** A position tool's input, or what is wrong with it in words. */
export function positionInput(input: Readonly<Record<string, unknown>>): PositionInput | string {
  const { path, line, symbol } = input
  if (
    typeof path !== 'string' ||
    path.length === 0 ||
    typeof line !== 'number' ||
    !Number.isInteger(line) ||
    line < 1 ||
    typeof symbol !== 'string' ||
    symbol.length === 0
  ) {
    return 'path, line (from 1) and symbol are needed'
  }
  return { path, line: line - 1, symbol }
}

export interface Located {
  readonly path: string
  /** 1-based. */
  readonly line: number
  readonly column: number
  readonly text: string
}

/** Locations as lines, at most `max`, then how many were left out. */
export function locationsText(found: readonly Located[], max: number): string {
  if (found.length === 0) return 'None found.'
  const lines = found.slice(0, max).map((l) => `${l.path}:${l.line}:${l.column}  ${l.text.trim()}`)
  const left = found.length - lines.length
  return [...lines, ...(left > 0 ? [`(${left} more left out)`] : [])].join('\n')
}

export interface ForeignTool {
  readonly name: string
  readonly description: string
  readonly inputSchema: object | undefined
}

/**
 * Other extensions' tools the agent may call: those an installed extension declares in its
 * `contributes.languageModelTools` (`declared`), not ours by name. The editor's own built-in tools
 * (a terminal, files, confirmations bound to its own chat) are in no extension's list: they only
 * repeat what the agent has, or need a chat of the editor's to run in.
 */
export function foreignTools(
  tools: readonly ForeignTool[],
  declared: ReadonlySet<string>,
): readonly ToolInfo[] {
  return tools
    .filter((t) => declared.has(t.name) && !OURS.has(t.name))
    .map((t) => ({
      name: t.name,
      description: t.description,
      inputSchema: t.inputSchema ?? { type: 'object' },
    }))
}

/** The tool names an extension's manifest declares, read defensively: a manifest is anyone's. */
export function declaredTools(manifest: unknown): readonly string[] {
  if (typeof manifest !== 'object' || manifest === null) return []
  const contributes = (manifest as { readonly contributes?: unknown }).contributes
  if (typeof contributes !== 'object' || contributes === null) return []
  const list = (contributes as { readonly languageModelTools?: unknown }).languageModelTools
  if (!Array.isArray(list)) return []
  return list.flatMap((entry: unknown) => {
    const name =
      typeof entry === 'object' && entry !== null ? (entry as { name?: unknown }).name : null
    return typeof name === 'string' ? [name] : []
  })
}

/** A tool result's parts as text: text parts as they are, any other part named by its kind. */
export function resultText(parts: readonly unknown[]): string {
  if (parts.length === 0) return '(no output)'
  return parts
    .map((part) => {
      if (typeof part === 'object' && part !== null && 'value' in part) {
        const value = (part as { readonly value: unknown }).value
        if (typeof value === 'string') return value
      }
      const keys = typeof part === 'object' && part !== null ? Object.keys(part) : []
      return `[${keys[0] ?? 'part'}]`
    })
    .join('\n')
}
