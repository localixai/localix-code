/**
 * The tools of this VS Code window the agent calls through the editor's MCP server: what the
 * language servers know (problems, definition, references, hover, symbols), asked through the
 * editor's own provider commands so any language with an extension answers, and the tools other
 * extensions register (`vscode.lm.tools`), passed through by name. A position is a path, a line
 * and the symbol on it, as the agent reads files; the pure half is `editor-tool-parts.ts`.
 */

import type { ToolInfo, Toolbox, ToolOutput } from '@localix-code/runtime'
import * as vscode from 'vscode'

import { problemsChipText } from '../context/problems.ts'
import { relativePath, workspaceUriOf } from '../workspace-path.ts'
import type { Located } from './editor-tool-parts.ts'
import {
  columnOf,
  declaredTools,
  EDITOR_TOOLS,
  foreignTools,
  locationsText,
  positionInput,
  resultText,
} from './editor-tool-parts.ts'

/** At most this many locations or symbols in one answer. */
const MAX_FOUND = 100

const said = (text: string, isError = false): ToolOutput => ({ text, isError })

type Place = vscode.Location | vscode.LocationLink

const targetOf = (place: Place): { uri: vscode.Uri; range: vscode.Range } =>
  'targetUri' in place
    ? { uri: place.targetUri, range: place.targetSelectionRange ?? place.targetRange }
    : { uri: place.uri, range: place.range }

async function located(places: readonly Place[]): Promise<Located[]> {
  const out: Located[] = []
  for (const place of places.slice(0, MAX_FOUND + 1)) {
    const { uri, range } = targetOf(place)
    const doc = await vscode.workspace.openTextDocument(uri)
    const line = range.start.line
    out.push({
      path: relativePath(uri.fsPath),
      line: line + 1,
      column: range.start.character + 1,
      text: line < doc.lineCount ? doc.lineAt(line).text : '',
    })
  }
  return out
}

/** The document and position a position tool names, or what is wrong in words. */
async function positionOf(
  input: Readonly<Record<string, unknown>>,
): Promise<{ uri: vscode.Uri; at: vscode.Position } | string> {
  const asked = positionInput(input)
  if (typeof asked === 'string') return asked
  let uri: vscode.Uri
  try {
    uri = workspaceUriOf(asked.path)
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
  const doc = await vscode.workspace.openTextDocument(uri)
  if (asked.line >= doc.lineCount) return `${asked.path} has ${doc.lineCount} lines`
  const text = doc.lineAt(asked.line).text
  const column = columnOf(text, asked.symbol)
  if (column === null) return `${asked.symbol} is not on line ${asked.line + 1}: ${text.trim()}`
  return { uri, at: new vscode.Position(asked.line, column) }
}

async function placesOf(command: string, input: Readonly<Record<string, unknown>>) {
  const where = await positionOf(input)
  if (typeof where === 'string') return said(where, true)
  const found = await vscode.commands.executeCommand<Place[] | undefined>(
    command,
    where.uri,
    where.at,
  )
  return said(locationsText(await located(found ?? []), MAX_FOUND))
}

const hoverText = (part: vscode.MarkdownString | vscode.MarkedString): string =>
  typeof part === 'string' ? part : part.value

async function hover(input: Readonly<Record<string, unknown>>): Promise<ToolOutput> {
  const where = await positionOf(input)
  if (typeof where === 'string') return said(where, true)
  const found = await vscode.commands.executeCommand<vscode.Hover[] | undefined>(
    'vscode.executeHoverProvider',
    where.uri,
    where.at,
  )
  const text = (found ?? []).flatMap((h) => h.contents.map(hoverText)).join('\n\n')
  return said(text.trim().length > 0 ? text : 'Nothing is known of it.')
}

async function symbols(input: Readonly<Record<string, unknown>>): Promise<ToolOutput> {
  const query = input['query']
  if (typeof query !== 'string' || query.length === 0) return said('query is needed', true)
  const found = await vscode.commands.executeCommand<vscode.SymbolInformation[] | undefined>(
    'vscode.executeWorkspaceSymbolProvider',
    query,
  )
  const list = (found ?? []).map((s) => ({
    path: relativePath(s.location.uri.fsPath),
    line: s.location.range.start.line + 1,
    column: s.location.range.start.character + 1,
    text: `${vscode.SymbolKind[s.kind]} ${s.name}${s.containerName ? ` in ${s.containerName}` : ''}`,
  }))
  return said(locationsText(list, MAX_FOUND))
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

type Input = Readonly<Record<string, unknown>>

/** This window's own tools by name; any other name is another extension's. */
const OWN: Readonly<Record<string, (input: Input) => Promise<ToolOutput>>> = {
  problems: async (input) => {
    const path = input['path']
    if (typeof path !== 'string') return said(problemsChipText(null))
    try {
      return said(problemsChipText(workspaceUriOf(path).fsPath))
    } catch (error) {
      return said(error instanceof Error ? error.message : String(error), true)
    }
  },
  definition: (input) => placesOf('vscode.executeDefinitionProvider', input),
  references: (input) => placesOf('vscode.executeReferenceProvider', input),
  hover,
  symbols,
}

/** The window's tools, read afresh on every list: an extension may add or drop one at any time. */
export const editorToolbox: Toolbox = {
  instructions:
    'Tools of the VS Code window the person works in: what its language servers know ' +
    '(problems, definitions, references, symbols) and the tools other extensions offer.',
  list: () => [...EDITOR_TOOLS, ...foreignList()],
  call: async (name, input) => {
    const own = OWN[name]
    return own === undefined ? foreign(name, input) : own(input)
  },
}
