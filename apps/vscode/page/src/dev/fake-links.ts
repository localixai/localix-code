/**
 * The dev page's answer to `links`: a path written in the transcript is a file when it resolves
 * inside the fake workspace (`CWD`) and is a kind of file it holds; a name with no extension is a
 * folder there. Line suffixes
 * (`:12`, `:3-9`, `#L3-L9`) are read off as the extension's resolver would.
 */
import type { Intent, LinkHit, Lines } from '@localix-code/contracts'

import type { FakeContext, Handlers } from './fake-context.ts'
import { CWD } from '@localix-code/fixtures'

const SUFFIX = /(?:#L(\d+)(?:C\d+)?(?:-L?(\d+))?|:(\d+)(?::\d+)?(?:-(\d+))?)$/

function lines(text: string): { readonly path: string; readonly lines: Lines | null } {
  const found = SUFFIX.exec(text)
  if (!found) return { path: text, lines: null }
  const start = Number(found[1] ?? found[3])
  const end = Number(found[2] ?? found[4] ?? start)
  return { path: text.slice(0, found.index), lines: { start, end: Math.max(start, end) } }
}

/** The kinds of file the fake workspace holds; `src/nowhere.ts` is the one it lacks. */
const FILE_TYPES: ReadonlySet<string> = new Set(['ts', 'tsx', 'md', 'json'])

function resolve(path: string, base: string): string | null {
  if (path.startsWith('~/') || /^https?:/.test(path)) return null
  const joined = path.startsWith('/') ? path : `${base}/${path}`
  const parts: string[] = []
  for (const name of joined.split('/')) {
    if (name === '..') parts.pop()
    else if (name && name !== '.') parts.push(name)
  }
  const absolute = `/${parts.join('/')}`
  const named = /\.(\w+)$/.exec(absolute)?.[1]
  const known = named === undefined || FILE_TYPES.has(named)
  return absolute.startsWith(CWD) && known && !absolute.includes('nowhere') ? absolute : null
}

function hit(text: string, base: string): LinkHit {
  const read = lines(text)
  const path = resolve(read.path, base)
  const folder = path !== null && !/\.\w+$/.test(path)
  return { text, path, lines: folder ? null : read.lines, folder }
}

export function linkHandlers(context: FakeContext): Handlers {
  return {
    links: (intent: Extract<Intent, { type: 'links' }>) =>
      context.later(40, () =>
        context.send({
          type: 'links',
          base: intent.base,
          hits: intent.candidates.map((text) => hit(text, intent.base ?? CWD)),
        }),
      ),
  }
}
