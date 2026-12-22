/**
 * What is known of a language server that may not run yet, with no editor: whether an extension
 * serves a language, which file has the editor start one, and whether an empty answer is one, or
 * is to be asked again since the server may not have read the project yet.
 */

const has = <K extends string>(of: unknown, key: K): of is Readonly<Record<K, unknown>> =>
  typeof of === 'object' && of !== null && key in of

/** A manifest's list under `key`, empty for anything else: a manifest is anyone's. */
const listed = (of: unknown, key: string): readonly unknown[] =>
  has(of, key) && Array.isArray(of[key]) ? of[key] : []

/** Whether the extension of `manifest` runs code of its own once `language` is opened. */
export function servesLanguage(manifest: unknown, language: string): boolean {
  if (!has(manifest, 'main') && !has(manifest, 'browser')) return false
  const contributes = has(manifest, 'contributes') ? manifest.contributes : null
  return (
    listed(manifest, 'activationEvents').includes(`onLanguage:${language}`) ||
    listed(contributes, 'languages').some((one) => has(one, 'id') && one.id === language)
  )
}

/** The language each file ending is of, by what the extensions of `manifests` say. */
export function languagesByEnding(manifests: readonly unknown[]): ReadonlyMap<string, string> {
  const found = new Map<string, string>()
  for (const manifest of manifests) {
    const contributes = has(manifest, 'contributes') ? manifest.contributes : null
    for (const one of listed(contributes, 'languages')) {
      if (!has(one, 'id') || typeof one.id !== 'string') continue
      for (const ending of listed(one, 'extensions'))
        if (typeof ending === 'string' && !found.has(ending)) found.set(ending, one.id)
    }
  }
  return found
}

const largest = (lists: readonly (readonly string[])[]): readonly string[] =>
  lists.toSorted((a, b) => b.length - a.length)[0] ?? []

/** How much of a path says which part of a project it is of: `packages/core`. */
const PART = 2

/**
 * A file of each of the `most` languages that `files` are mostly in, from the part of the project
 * that has most of them: a lone settings file at the root is often a project of its own.
 */
export function mainFiles(
  files: readonly string[],
  languageOf: (file: string) => string | null,
  most: number,
): readonly string[] {
  const parts = new Map<string, Map<string, string[]>>()
  for (const file of files) {
    const language = languageOf(file)
    if (language === null) continue
    const part = file.split('/').slice(0, -1).slice(0, PART).join('/')
    const of = parts.get(language) ?? new Map<string, string[]>()
    of.set(part, [...(of.get(part) ?? []), file])
    parts.set(language, of)
  }
  return [...parts.values()]
    .map((of) => [...of.values()])
    .toSorted((a, b) => b.flat().length - a.flat().length)
    .slice(0, most)
    .flatMap((of) => largest(of).slice(0, 1))
}

/** How long after the first question a server may still be reading the project. */
const READING_MS = 60_000

/** The pauses before an empty answer is asked again. */
const PAUSES: readonly number[] = [500, 1000, 2000, 3000]

/** What is known of a language's servers in this window. */
export interface Served {
  /** Whether an extension here runs code for it. */
  readonly served: boolean
  /** Whether one has ever answered with something. */
  readonly answered: boolean
  /** When the first question was asked. */
  readonly since: number
}

/** How long to wait before the same is asked again, after `asked` empty answers; null when the
 *  last one is the answer. */
export function pauseBefore(asked: number, known: Served, now: number): number | null {
  if (known.answered || !known.served || now - known.since > READING_MS) return null
  return PAUSES[asked - 1] ?? null
}

/** What an empty answer adds of a language none has answered for; null when it is one to trust. */
export function emptyNote(known: Served, language: string): string | null {
  if (known.answered) return null
  return known.served
    ? `(no language server has answered for ${language} here yet: it may still be reading the project; ask again later, or search the text)`
    : `(no extension of this window serves ${language}: search the text instead)`
}
