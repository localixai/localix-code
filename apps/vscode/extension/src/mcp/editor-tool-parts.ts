/**
 * The pure half of the tools the editor offers the agent through its MCP server: their names and
 * input schemas, where a symbol sits in a file, the input of a tool that takes a position,
 * locations written as `path:line:col  text` lines, a file's outline, the tools other extensions declare, and a
 * tool result's parts as text.
 */
import type { ToolInfo } from '@localix-code/runtime'
import { UPFRONT } from '@localix-code/runtime'

const PLACE = {
  path: { type: 'string', description: 'The file, relative to the workspace or absolute' },
  line: {
    type: 'integer',
    minimum: 1,
    description: 'The line the symbol is on, from 1; the nearest line that has it is taken',
  },
  symbol: { type: 'string', description: 'The identifier on that line' },
} as const

const POSITION = {
  type: 'object',
  properties: PLACE,
  required: ['path', 'line', 'symbol'],
} as const

/** Said of a tool that changes nothing: an agent may then ask several at once. */
const READS = { annotations: { readOnlyHint: true } } as const

/** What `definition` finds of a symbol, by the word that asks for it. */
export const DEFINITIONS = ['definition', 'implementation', 'type'] as const

/** The tools of this window, as `tools/list` names them, here from the chat's first turn. */
export const EDITOR_TOOLS: readonly ToolInfo[] = [
  {
    ...READS,
    ...UPFRONT,
    name: 'problems',
    description:
      'The errors and warnings VS Code finds now (language servers, linters) in one file, or in ' +
      'every file changed in this chat. Waits until the editor has looked at your last edit, so ' +
      'ask it right after one, before a build.',
    inputSchema: {
      type: 'object',
      properties: { path: { type: 'string', description: 'One file; leave out for all' } },
    },
  },
  {
    ...READS,
    ...UPFRONT,
    name: 'definition',
    description:
      'Where a symbol is defined, by the language server: exact, unlike a text search; or what ' +
      'implements it, or its type.',
    inputSchema: {
      ...POSITION,
      properties: {
        ...PLACE,
        of: { type: 'string', enum: [...DEFINITIONS], description: 'definition, unless you say' },
      },
    },
  },
  {
    ...READS,
    ...UPFRONT,
    name: 'references',
    description:
      'Every place a symbol is used, by the language server: the call sites to change before ' +
      'changing a signature (to rename, use `rename`). As complete as the project the server ' +
      'knows: a file outside it (no tsconfig, say) is not searched.',
    inputSchema: POSITION,
  },
  {
    ...UPFRONT,
    name: 'rename',
    description:
      'Renames a symbol everywhere it is used, by the language server, and saves the files: ' +
      'imports, exports and shadowed names right, in one call instead of an edit a place.',
    inputSchema: {
      type: 'object',
      properties: { ...PLACE, to: { type: 'string', description: 'The new name' } },
      required: ['path', 'line', 'symbol', 'to'],
    },
  },
  {
    ...READS,
    ...UPFRONT,
    name: 'hover',
    description: "A symbol's type and documentation, as the editor shows them on hover.",
    inputSchema: POSITION,
  },
  {
    ...READS,
    ...UPFRONT,
    name: 'symbols',
    description:
      'Functions, classes, types and constants: those of one file as its outline (`path`), or ' +
      'those of the workspace whose name matches (`query`).',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Part of the name' },
        path: { type: 'string', description: 'One file, for its outline' },
      },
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

/** Where `symbol` sits in `lines`: on the line asked when it has it, else on the nearest that has. */
export function nearest(
  lines: readonly string[],
  { line, symbol }: Pick<PositionInput, 'line' | 'symbol'>,
): { readonly line: number; readonly column: number } | null {
  for (let away = 0; away < lines.length + line; away++) {
    for (const at of away === 0 ? [line] : [line - away, line + away]) {
      const text = lines[at]
      const column = text === undefined ? null : columnOf(text, symbol)
      if (column !== null) return { line: at, column }
    }
  }
  return null
}

/** A symbol of a file's outline, and those inside it. */
export interface Outlined {
  readonly name: string
  readonly kind: string
  /** 1-based, its first line and its last. */
  readonly from: number
  readonly to: number
  readonly children: readonly Outlined[]
}

/** How deep an outline goes: a function's own locals say nothing of the file. */
const DEPTH = 2

/** A file's outline as lines, at most `max`: `12-40  Class Cart`, what is in it one step in. */
export function outlineText(symbols: readonly Outlined[], max: number): string {
  const lines: string[] = []
  const walk = (list: readonly Outlined[], depth: number): void => {
    for (const { name, kind, from, to, children } of list) {
      lines.push(`${'  '.repeat(depth)}${from === to ? from : `${from}-${to}`}  ${kind} ${name}`)
      if (depth + 1 < DEPTH) walk(children, depth + 1)
    }
  }
  walk(symbols, 0)
  if (lines.length === 0) return 'None found.'
  const left = lines.length - max
  return [...lines.slice(0, max), ...(left > 0 ? [`(${left} more left out)`] : [])].join('\n')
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

/** At most this many lines that still say the old name are told. */
const MAX_LEFT = 10

/** The lines of a renamed file that still say the old name: an export kept under it for others, a
 *  comment, a text. The server leaves them, and an agent that is not told takes them for none. */
export const stillNamed = (path: string, text: string, name: string): readonly Located[] =>
  text.split(/\r?\n/).flatMap((line, at) => {
    const column = columnOf(line, name)
    return column === null ? [] : [{ path, line: at + 1, column: column + 1, text: line }]
  })

/** What was renamed, a file a line, and where those files still say the old name. */
export function renamedText(
  names: { readonly from: string; readonly to: string },
  files: readonly { readonly path: string; readonly places: number }[],
  still: readonly Located[],
): string {
  const places = files.reduce((sum, file) => sum + file.places, 0)
  const head = `Renamed ${names.from} to ${names.to}: ${places} ${places === 1 ? 'place' : 'places'} in ${files.length} ${files.length === 1 ? 'file' : 'files'}, saved.`
  return [
    head,
    ...files.map((file) => `${file.path}: ${file.places}`),
    ...(still.length > 0
      ? [`They still say ${names.from} (an export's old name, a comment, a text), left as it was:`]
      : []),
    ...(still.length > 0 ? [locationsText(still, MAX_LEFT)] : []),
  ].join('\n')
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
