/**
 * One owner of why a place has nothing yet (TERM-150, `home/machine-wait.tsx`), held as
 * `one-owner.test.ts` holds a class: every file of the ui that draws a skeleton (the kit's bars and
 * rows, a list of starts', the chat's opening log, the composer's or Settings' waiting rows) reads
 * the owner, so no place can wait on a computer that will not answer for ever. The few that wait
 * on something else say what, here; a new one is either wrapped or named with its reason.
 */
import { expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

const SRC = join(import.meta.dir, '..', 'src')

/** What draws a skeleton or a placeholder block: the kit's primitives, the waiting parts made of
 *  them, and any element drawn with a skeleton's or a waiting place's class of its own (a chip's
 *  placeholder, a card or a row standing in for one still read). */
const SKELETONS =
  /\b(SkeletonBar|SkeletonRows|StartListWaiting|OpeningLog|ComposerWaiting|SettingsWaiting)\b|lx-skeleton|lx-waiting\b|-placeholder\b|data-waiting/

/** The primitives themselves, and the places that wait on something other than the computer. */
const NOT_THE_COMPUTER: Readonly<Record<string, string>> = {
  'controls/skeleton.tsx': 'the primitive',
  'home/agent-catalog.tsx': 'the registry, which the computer in reach reads from the network',
  'first-run/agent-choice.tsx': 'the registry, as the catalogue of agents above',
  'controls/start-list.tsx': 'the primitive',
  'session/opening-log.tsx': 'the primitive',
  'catalog.ts': 'exports the primitives to the catalogue',
  'home/account-foot.tsx': 'the account’s own answer, not the computer’s',
  'workspace/window-skeleton.tsx': 'the first frame, before the account has answered',
}

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return sources(path)
    return /\.tsx?$/.test(entry.name) ? [path] : []
  })
}

test('every place that draws a skeleton reads why it has nothing yet', () => {
  const unowned = sources(SRC)
    .map((path) => ({ file: relative(SRC, path), text: readFileSync(path, 'utf8') }))
    .filter(({ file, text }) => SKELETONS.test(text) && !(file in NOT_THE_COMPUTER))
    .filter(({ file, text }) => file !== 'home/machine-wait.tsx' && !text.includes('MachineWait'))
    .map(({ file }) => file)
  expect(unowned).toEqual([])
})

test('every place named as waiting on something else still draws a skeleton', () => {
  const stale = Object.keys(NOT_THE_COMPUTER).filter(
    (file) => !SKELETONS.test(readFileSync(join(SRC, file), 'utf8')),
  )
  expect(stale).toEqual([])
})

test('the word is worked out in one place, the ui’s scope, which every scope of a window passes on', () => {
  // A scope that gave its places a word of its own, from slots without the window's computers,
  // is how a chat in a project waited for ever while the side said why (TERM-150).
  const givers = sources(SRC)
    .filter((path) => readFileSync(path, 'utf8').includes('<MachineWaitProvider'))
    .map((path) => relative(SRC, path))
  expect(givers).toEqual(['scope.tsx'])
  expect(readFileSync(join(SRC, 'scope.tsx'), 'utf8')).toContain('withWindow(own, useSlots())')
})
