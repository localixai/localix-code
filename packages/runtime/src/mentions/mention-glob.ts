/**
 * The `@` mention search, pure: the folders it skips, and whether a path matches what was typed,
 * each typed letter in order, any case: `src/ma` finds `src/main.ts` and `source/mail/app.ts`.
 */

/** Folders never offered: installed packages, version control, build output. */
export const IGNORED_NAMES = [
  'node_modules',
  '.git',
  '.hg',
  '.svn',
  'dist',
  'out',
  'build',
  'target',
  '.next',
  '.turbo',
  'coverage',
  '.venv',
  '__pycache__',
] as const

/** Characters no name is looked for by, dropped from what was typed. */
const GLOB_SPECIAL = /[*?[\]{}!,\\]/g

/** Whether each typed letter appears in order in `candidate`, any case. */
export function fuzzyMatches(text: string, candidate: string): boolean {
  const wanted = text.replace(GLOB_SPECIAL, '').toLowerCase()
  const hay = candidate.toLowerCase()
  let at = 0
  for (const char of wanted) {
    at = hay.indexOf(char, at)
    if (at < 0) return false
    at += 1
  }
  return true
}
