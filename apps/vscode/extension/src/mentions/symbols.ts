/**
 * The workspace's symbols for the `@` list, from the language servers through
 * `vscode.executeWorkspaceSymbolProvider`: each a symbol chip at its lines, declarations first
 * (`pick-symbols.ts`), described by its file and folder; and the active editor's own symbols.
 */
import type { Suggestion, SymbolKind } from '@localix-code/contracts'
import * as vscode from 'vscode'

import { fileAndFolder } from '../workspace-path.ts'
import type { SymbolRow } from './pick-symbols.ts'
import { pickSymbols } from './pick-symbols.ts'

const KIND_OF = new Map<vscode.SymbolKind, SymbolKind>([
  [vscode.SymbolKind.Class, 'class'],
  [vscode.SymbolKind.Struct, 'class'],
  [vscode.SymbolKind.Interface, 'interface'],
  [vscode.SymbolKind.Function, 'function'],
  [vscode.SymbolKind.Method, 'method'],
  [vscode.SymbolKind.Constructor, 'method'],
  [vscode.SymbolKind.Variable, 'variable'],
  [vscode.SymbolKind.Field, 'variable'],
  [vscode.SymbolKind.Property, 'variable'],
  [vscode.SymbolKind.Constant, 'constant'],
  [vscode.SymbolKind.Enum, 'type'],
  [vscode.SymbolKind.Module, 'module'],
  [vscode.SymbolKind.Namespace, 'module'],
  [vscode.SymbolKind.Package, 'module'],
])

function symbolRow(
  name: string,
  kind: vscode.SymbolKind,
  uri: vscode.Uri,
  range: vscode.Range,
): SymbolRow | null {
  if (uri.scheme !== 'file') return null
  return {
    ref: {
      kind: 'symbol',
      path: uri.fsPath,
      lines: { start: range.start.line + 1, end: range.end.line + 1 },
      name,
      symbol: KIND_OF.get(kind) ?? 'other',
    },
    scope: null,
    label: name,
    detail: fileAndFolder(uri.fsPath),
    group: 'symbols',
    icon: 'symbol',
  }
}

const isRow = (row: SymbolRow | null): row is SymbolRow => row !== null

/** The symbols the language servers find for `text`; empty for nothing typed. */
export async function findSymbols(text: string): Promise<readonly Suggestion[]> {
  if (text.trim().length === 0) return []
  const found = await vscode.commands.executeCommand<vscode.SymbolInformation[] | undefined>(
    'vscode.executeWorkspaceSymbolProvider',
    text.trim(),
  )
  return pickSymbols(
    (found ?? [])
      .map((symbol) =>
        symbolRow(symbol.name, symbol.kind, symbol.location.uri, symbol.location.range),
      )
      .filter(isRow),
  )
}

type Outline = vscode.DocumentSymbol | vscode.SymbolInformation

function flatten(uri: vscode.Uri, symbols: readonly Outline[]): (SymbolRow | null)[] {
  return symbols.flatMap((symbol) =>
    'children' in symbol
      ? [symbolRow(symbol.name, symbol.kind, uri, symbol.range), ...flatten(uri, symbol.children)]
      : [symbolRow(symbol.name, symbol.kind, symbol.location.uri, symbol.location.range)],
  )
}

/** The active editor's symbols, in document order (classes and their members). */
export async function activeDocumentSymbols(): Promise<readonly Suggestion[]> {
  const uri = vscode.window.activeTextEditor?.document.uri
  if (uri === undefined) return []
  const found = await vscode.commands.executeCommand<Outline[] | undefined>(
    'vscode.executeDocumentSymbolProvider',
    uri,
  )
  return flatten(uri, found ?? []).filter(isRow)
}
