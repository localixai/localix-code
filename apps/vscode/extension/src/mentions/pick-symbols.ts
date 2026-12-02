/**
 * Which workspace symbols the `@` list offers, pure: declarations (classes, interfaces,
 * functions, methods, types, modules, constants) and not the locals a language server also
 * returns (variables, fields, properties, others) unless nothing else matched; each name once per
 * file, at most `MAX_SYMBOLS`.
 */
import type { Suggestion, SymbolKind } from '@localix-code/contracts'

const MAX_SYMBOLS = 12

const DECLARATIONS: ReadonlySet<SymbolKind> = new Set([
  'class',
  'interface',
  'function',
  'method',
  'type',
  'module',
  'constant',
])

export type SymbolRow = Suggestion & {
  readonly ref: Extract<Suggestion['ref'], { readonly kind: 'symbol' }>
}

export function pickSymbols(rows: readonly SymbolRow[], max: number = MAX_SYMBOLS): SymbolRow[] {
  const declared = rows.filter((row) => DECLARATIONS.has(row.ref.symbol))
  const offered = declared.length > 0 ? declared : rows
  const seen = new Set<string>()
  return offered
    .filter((row) => {
      const key = `${row.ref.name}\u0000${row.ref.path}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .slice(0, max)
}
