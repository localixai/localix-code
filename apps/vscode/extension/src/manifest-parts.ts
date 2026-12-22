/**
 * What an extension's manifest holds, read defensively: a manifest is anyone's, so a part that is
 * not of the shape asked for is as good as absent.
 */
export const has = <K extends string>(of: unknown, key: K): of is Readonly<Record<K, unknown>> =>
  typeof of === 'object' && of !== null && key in of

/** The list `of` has under `key`; empty for anything else. */
export const listed = (of: unknown, key: string): readonly unknown[] =>
  has(of, key) && Array.isArray(of[key]) ? of[key] : []

/** What the manifest contributes under `key` (its `contributes.<key>`), entry by entry. */
export const contributed = (manifest: unknown, key: string): readonly unknown[] =>
  listed(has(manifest, 'contributes') ? manifest.contributes : null, key)
