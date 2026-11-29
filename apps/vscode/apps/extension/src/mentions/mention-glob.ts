/**
 * The `@` mention search, pure: the fuzzy glob the workspace search takes for what the person
 * typed, the folders it skips, and whether a name matches what was typed. `src/ma` finds
 * `src/main.ts` and `source/mail/app.ts`: each typed letter in order, any case, `/` between
 * folder parts.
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

export const MENTION_EXCLUDE = `**/{${IGNORED_NAMES.join(',')}}/**`

/** Characters a glob gives meaning to, dropped from what was typed. */
const GLOB_SPECIAL = /[*?[\]{}!,\\]/g

function letterClass(char: string): string {
  const lower = char.toLowerCase()
  const upper = char.toUpperCase()
  return lower === upper ? char : `[${lower}${upper}]`
}

function fuzzySegment(segment: string): string {
  return `*${Array.from(segment, letterClass).join('*')}*`
}

/** Every file for nothing typed; otherwise each folder part fuzzy, the last one the file's name. */
export function mentionGlob(text: string): string {
  const segments = text
    .replace(GLOB_SPECIAL, '')
    .split('/')
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0)
  if (segments.length === 0) return '**/*'
  return `**/${segments.map(fuzzySegment).join('/**/')}`
}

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
