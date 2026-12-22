/**
 * The files that use what a changed file declares. An edit breaks the code that calls it, in
 * files nobody opened, and the editor looks only at open ones: so what each changed file declares
 * is asked for by its references, for a short time in all, and the files found are looked at too.
 */
import * as vscode from 'vscode'

import { ownUri } from '../workspace-path.ts'
import { within } from './within.ts'

/** The files found, the first found first. */
export interface UsedBy {
  readonly uris: readonly vscode.Uri[]
  /** False when the time or the number ended the search: there may be more. */
  readonly whole: boolean
}

/** What holds things others use by name: a type's own members, a namespace's. */
const HOLDERS: ReadonlySet<vscode.SymbolKind> = new Set([
  vscode.SymbolKind.Class,
  vscode.SymbolKind.Enum,
  vscode.SymbolKind.Interface,
  vscode.SymbolKind.Module,
  vscode.SymbolKind.Namespace,
  vscode.SymbolKind.Struct,
])

type Declared = vscode.DocumentSymbol | vscode.SymbolInformation

/** Where a symbol's name is. */
const nameOf = (one: Declared): vscode.Position =>
  'location' in one ? one.location.range.start : one.selectionRange.start

const members = (one: Declared): readonly Declared[] =>
  'children' in one && HOLDERS.has(one.kind) ? one.children : []

interface Name {
  readonly uri: vscode.Uri
  readonly at: vscode.Position
}

/** The names each of `uris` declares: those of every file, then those inside its types. */
async function namesIn(uris: readonly vscode.Uri[]): Promise<readonly Name[]> {
  const outlines = await Promise.all(
    uris.map(async (uri) => ({
      uri,
      declared:
        (await vscode.commands.executeCommand<Declared[] | undefined>(
          'vscode.executeDocumentSymbolProvider',
          uri,
        )) ?? [],
    })),
  )
  const named = (pick: (one: Declared) => readonly Declared[]): readonly Name[] =>
    outlines.flatMap(({ uri, declared }) =>
      declared.flatMap(pick).map((one) => ({ uri, at: nameOf(one) })),
    )
  return [...named((one) => [one]), ...named(members)]
}

/** The files that use what `uris` declare, `most` at most, looked for `ms` long at most. */
export async function usedBy(
  uris: readonly vscode.Uri[],
  { ms, most }: { readonly ms: number; readonly most: number },
): Promise<UsedBy> {
  const until = Date.now() + ms
  const own = new Set(uris.map(String))
  const found = new Map<string, vscode.Uri>()
  const done = (whole: boolean): UsedBy => ({ uris: [...found.values()].slice(0, most), whole })
  // One after another: a language server takes one at a time, and what waits cannot be taken back.
  for (const { uri, at } of (await within(namesIn(uris), ms)) ?? []) {
    if (found.size >= most) return done(false)
    const places = await within(
      vscode.commands.executeCommand<vscode.Location[] | undefined>(
        'vscode.executeReferenceProvider',
        uri,
        at,
      ),
      until - Date.now(),
    )
    if (Date.now() >= until) return done(false)
    for (const place of places ?? []) {
      const user = ownUri(place.uri)
      if (!own.has(String(user))) found.set(String(user), user)
    }
  }
  return done(true)
}
