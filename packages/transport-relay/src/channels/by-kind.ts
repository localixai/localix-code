/**
 * A strategy per variant of a union tagged by `kind`, matched in full (`docs/typescript.md` S5):
 * the type checker names every table a new variant must join.
 */

/** One function per kind of `U`, each taking its own variant. */
export type ByKind<U extends { readonly kind: string }, T> = {
  readonly [K in U['kind']]: (value: Extract<U, { readonly kind: K }>) => T
}

/** `table`'s function for `value`'s kind, applied to it. */
export function byKind<U extends { readonly kind: string }, T>(table: ByKind<U, T>, value: U): T {
  const of = table[value.kind as U['kind']] as (value: U) => T
  return of(value)
}
