/**
 * What the window over other apps is drawn as at each moment (`spot-open.tsx`): a field, one line
 * while the agent works, its question, an answer to read. The line says what the agent is at in its
 * own words; read, the talk is all there, from the beginning of its last answer. The projects it can be asked in are here too. Pure.
 */
import type { Item, SessionRow } from '@localix-code/contracts'

import { basename, dirname, isTemporary } from '../lib/paths.ts'
import { serverTool } from '../lib/tool-words.ts'
import { windowTitle } from '../lib/window-face.ts'

/** `works` is one line and `call` a call's card (`spot-call.tsx`); the others are as tall as what they hold. */
export type Face = 'fresh' | 'works' | 'asks' | 'answer' | 'call'

export function faceOf(at: {
  /** The agent waits for the person. */
  readonly asks: boolean
  readonly busy: boolean
  /** Something was asked here. */
  readonly asked: boolean
  /** There is more to read than a line, or the person unfolded the talk. */
  readonly open: boolean
}): Face {
  if (at.asks) return 'asks'
  if (at.busy) return at.open ? 'answer' : 'works'
  return at.asked ? 'answer' : 'fresh'
}

export const lastAsked = (items: readonly Item[]): number =>
  items.findLastIndex((item) => 'echo' in item)

/** Said to the person: a thought is timed, and is not. */
const isSaid = (item: Item): item is Extract<Item, { readonly markdown: string }> =>
  'markdown' in item && !('startedAt' in item) && item.subagent === null

/** A line of Markdown as plain words: a status has no room for marks. */
const plain = (line: string): string =>
  line
    .replace(/^\s*(?:[-*+]|\d+[.)]|#+|>)\s+/, '')
    .replaceAll(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replaceAll(/[*_`~]+/g, '')
    .trim()

/** What came last in the turn: a step by its title, a tool's by a name a person would give it, words by their last line; null, nothing yet. */
export function saysOf(items: readonly Item[]): string | null {
  const last = items.slice(lastAsked(items) + 1).findLast((item) => 'tool' in item || isSaid(item))
  if (last === undefined) return null
  if ('tool' in last)
    return windowTitle(last.title, last.input) ?? serverTool(last.title)?.name ?? last.title
  if (!('markdown' in last)) return null
  // A rule, a bare bullet or the end of a code block says nothing.
  return (
    last.markdown
      .split('\n')
      .map(plain)
      .findLast((line) => /[\p{L}\p{N}]/u.test(line)) ?? null
  )
}

/** The agent's last answer whole, as it is copied: one broken by a tool's run is its last part. */
export function answeredIn(items: readonly Item[]): string {
  const turn = items.slice(lastAsked(items) + 1)
  const last = turn.slice(turn.findLastIndex((item) => 'tool' in item) + 1)
  return last
    .flatMap((item) => (isSaid(item) ? [item.markdown] : []))
    .join('')
    .trim()
}

/** What the agent has answered last, or writes now; null, nothing yet. */
export const answerIn = (items: readonly Item[]) =>
  items.slice(lastAsked(items) + 1).findLast(isSaid) ?? null

/** The same from its beginning, as plain words. */
export function repliedIn(items: readonly Item[]): string | null {
  const answer = answerIn(items)?.markdown ?? ''
  const words = answer.split('\n').map(plain).filter(Boolean).join(' ')
  return words === '' ? null : words
}

/** More words than a line or two hold. */
const LINE_MOST = 160

export const isLong = (words: string): boolean =>
  words.length > LINE_MOST || /\n\s*\n/.test(words.trim())

/** The talk as it is read. The question it began with is what the window's first line says, until there
 *  is another. */
export const talkOf = (items: readonly Item[]): readonly Item[] =>
  lastAsked(items) === 0 ? items.slice(1) : items

/** The person's last question in its own words, of a chat as it is shown (`spot-shown.ts`). */
export function askedIn(items: readonly Item[]): string {
  const asked = items[lastAsked(items)]
  if (asked === undefined || !('parts' in asked)) return ''
  return asked.parts
    .flatMap((part) => ('text' in part ? [part.text] : []))
    .join('')
    .replaceAll(/\s+/g, ' ')
    .trim()
}

export interface ProjectAt {
  readonly path: string
  readonly name: string
  /** The folder it is in, where another one has its name; null, the name tells it. */
  readonly near: string | null
}

/** More than are found at a glance. */
const PROJECTS_MOST = 12

/** The projects a session can be begun in: the one of now, then those last worked in. */
export function projectsOf(
  now: string | null,
  sessions: readonly SessionRow[],
): readonly ProjectAt[] {
  const late = sessions.toSorted((a, b) => b.orderAt - a.orderAt).map(({ cwd }) => cwd)
  const paths = [...new Set([now ?? '', ...late])]
    .filter((path) => path !== '' && (path === now || !isTemporary(path)))
    .slice(0, PROJECTS_MOST)
  const names = paths.map(basename)
  return paths.map((path) => {
    const name = basename(path)
    const isOnly = names.filter((each) => each === name).length === 1
    return { path, name, near: isOnly ? null : dirname(path) }
  })
}
