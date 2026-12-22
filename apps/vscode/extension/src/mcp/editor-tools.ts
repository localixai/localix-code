/**
 * The tools of this VS Code window the agent calls through the editor's MCP server: what the
 * language servers know (problems, definition, references, a rename, hover, symbols), asked
 * through the editor's own provider commands so any language with an extension answers, and the
 * tools other extensions register (`vscode.lm.tools`), passed through by name. A position is a
 * path, a line and the symbol on it, as the agent reads files (`positions.ts`); the pure half is
 * `editor-tool-parts.ts`.
 */

import type { ToolInfo, Toolbox, ToolOutput } from '@localix-code/runtime'
import * as vscode from 'vscode'

import { caughtUp } from '../context/caught-up.ts'
import { READING } from '../context/language-servers.ts'
import { relativePath, workspaceUriOf } from '../workspace-path.ts'
import type { EditorParts } from './editor-parts.ts'
import { current } from './editor-parts.ts'
import type { Outlined } from './editor-tool-parts.ts'
import {
  declaredTools,
  DEFINITIONS,
  EDITOR_TOOLS,
  foreignTools,
  locationsText,
  outlineText,
  resultText,
} from './editor-tool-parts.ts'
import { located, MAX_FOUND, placeOf } from './positions.ts'
import { problemsNow } from './problems-now.ts'
import { rename } from './rename.ts'

const said = (text: string, isError = false): ToolOutput => ({ text, isError })

type Input = Readonly<Record<string, unknown>>
type Places = readonly (vscode.Location | vscode.LocationLink)[]

const noted = (text: string, ...notes: readonly (string | null)[]): ToolOutput =>
  said([text, ...notes.filter((note) => note !== null)].join('\n'))

/** The places `command` of the editor finds for the symbol a tool's input names. */
async function placesOf(parts: EditorParts, command: string, input: Input): Promise<ToolOutput> {
  const { doc, at, note } = await placeOf(parts, input)
  const asked = await parts.servers.asked(doc, () =>
    vscode.commands.executeCommand<Places | undefined>(command, doc.uri, at),
  )
  return noted(locationsText(await located(asked.found), MAX_FOUND), note, asked.note)
}

/** The editor's command for each thing `definition` finds. */
const DEFINES: Readonly<Record<(typeof DEFINITIONS)[number], string>> = {
  definition: 'vscode.executeDefinitionProvider',
  implementation: 'vscode.executeImplementationProvider',
  type: 'vscode.executeTypeDefinitionProvider',
}

const definition = (parts: EditorParts, input: Input): Promise<ToolOutput> =>
  placesOf(parts, DEFINES[DEFINITIONS.find((one) => one === input['of']) ?? 'definition'], input)

const hoverText = (part: vscode.MarkdownString | vscode.MarkedString): string =>
  typeof part === 'string' ? part : part.value

async function hover(parts: EditorParts, input: Input): Promise<ToolOutput> {
  const { doc, at, note } = await placeOf(parts, input)
  const asked = await parts.servers.asked(doc, () =>
    vscode.commands.executeCommand<vscode.Hover[] | undefined>(
      'vscode.executeHoverProvider',
      doc.uri,
      at,
    ),
  )
  const text = asked.found.flatMap((h) => h.contents.map(hoverText)).join('\n\n')
  return noted(text.trim().length > 0 ? text : 'Nothing is known of it.', note, asked.note)
}

const kindOf = (kind: vscode.SymbolKind): string => vscode.SymbolKind[kind]

/** A symbol of an outline, of either shape a provider gives. */
const outlined = (one: vscode.DocumentSymbol | vscode.SymbolInformation): Outlined => {
  const range = 'location' in one ? one.location.range : one.range
  return {
    name: one.name,
    kind: kindOf(one.kind),
    from: range.start.line + 1,
    to: range.end.line + 1,
    children: 'children' in one ? one.children.map(outlined) : [],
  }
}

async function outline(path: string): Promise<ToolOutput> {
  const uri = workspaceUriOf(path)
  await caughtUp([uri])
  const found = await vscode.commands.executeCommand<
    (vscode.DocumentSymbol | vscode.SymbolInformation)[] | undefined
  >('vscode.executeDocumentSymbolProvider', uri)
  return said(outlineText((found ?? []).map(outlined), MAX_FOUND))
}

/** Said when no symbol matches: the servers search the projects they have read. */
const OF_READ = '(of the projects a file is open in: a text search reaches every file)'

async function symbols(parts: EditorParts, input: Input): Promise<ToolOutput> {
  const { query, path } = input
  if (typeof path === 'string' && path !== '') return outline(path)
  if (typeof query !== 'string' || query.length === 0) return said('query or path is needed', true)
  await current(parts)
  const read = await parts.servers.readyForAll()
  const found = await vscode.commands.executeCommand<vscode.SymbolInformation[] | undefined>(
    'vscode.executeWorkspaceSymbolProvider',
    query,
  )
  const list = (found ?? []).map((s) => ({
    path: relativePath(s.location.uri.fsPath),
    line: s.location.range.start.line + 1,
    column: s.location.range.start.character + 1,
    text: `${kindOf(s.kind)} ${s.name}${s.containerName ? ` in ${s.containerName}` : ''}`,
  }))
  return noted(
    locationsText(list, MAX_FOUND),
    list.length > 0 ? null : OF_READ,
    read ? null : READING,
  )
}

/** Tools the installed extensions declare, the editor's built-in ones left out. */
function foreignList(): readonly ToolInfo[] {
  const declared = new Set(
    vscode.extensions.all
      .filter((extension) => !extension.id.startsWith('vscode.'))
      .flatMap((extension) => declaredTools(extension.packageJSON)),
  )
  return foreignTools(vscode.lm.tools, declared)
}

async function foreign(name: string, input: object): Promise<ToolOutput> {
  if (!foreignList().some((t) => t.name === name)) return said(`${name} is not a tool here`, true)
  const result = await vscode.lm.invokeTool(name, { input, toolInvocationToken: undefined })
  return said(resultText(result.content))
}

/** This window's own tools by name; any other name is another extension's. */
const ownTools = (
  parts: EditorParts,
): Readonly<Record<string, (input: Input) => Promise<ToolOutput>>> => ({
  problems: ({ path }) => problemsNow(parts, typeof path === 'string' && path !== '' ? path : null),
  definition: (input) => definition(parts, input),
  references: (input) => placesOf(parts, 'vscode.executeReferenceProvider', input),
  rename: (input) => rename(parts, input),
  hover: (input) => hover(parts, input),
  symbols: (input) => symbols(parts, input),
})

/** The window's tools, read afresh on every list: an extension may add or drop one at any time. A
 *  tool that throws is an error the agent reads (`runtime`'s MCP). */
export function editorToolbox(parts: EditorParts): Toolbox {
  const own = ownTools(parts)
  return {
    instructions:
      'Tools of the VS Code window the person works in: what its language servers know ' +
      '(problems after an edit, definitions, references, a rename everywhere, symbols) and the ' +
      'tools other extensions offer.',
    list: () => [...EDITOR_TOOLS, ...foreignList()],
    call: async (name, input) => {
      const tool = own[name]
      return tool === undefined ? foreign(name, input) : tool(input)
    },
  }
}
