/**
 * Where entries may go in their tree: never into themselves or a folder inside them, never back
 * into their own folder, never across projects; a name the folder holds refused in words; and a
 * path typed at a prompt quoted when the shell would read it.
 */
import { expect, test } from 'bun:test'

import {
  collision,
  goingInto,
  moveQuestion,
  movesInto,
  offered,
  shellQuoted,
} from '../src/drag/rules.ts'

const ROOT = '/p'
const file = (path: string) => ({ root: ROOT, path, folder: false })
const folder = (path: string) => ({ root: ROOT, path, folder: true })

test('a folder is not offered to itself, to what it holds, or to the folder it is in', () => {
  expect(offered([folder('src')], ROOT, 'src')).toBe(false)
  expect(offered([folder('src')], ROOT, 'src/lib')).toBe(false)
  expect(offered([folder('src')], ROOT, '')).toBe(false)
  expect(offered([file('src/a.ts')], ROOT, 'src')).toBe(false)
  expect(offered([folder('src')], ROOT, 'srcs')).toBe(true)
  expect(offered([file('src/a.ts')], ROOT, '')).toBe(true)
  expect(offered([file('src/a.ts')], '/other', '')).toBe(false)
  expect(offered([], ROOT, '')).toBe(false)
})

test('of several entries, each is judged: one already there stays, a folder into itself refuses', () => {
  const some = [file('src/a.ts'), file('lib/b.ts')]
  expect(offered(some, ROOT, 'src')).toBe(true)
  expect(goingInto(some, 'src')).toEqual([file('lib/b.ts')])
  expect(offered([file('src/a.ts'), file('src/b.ts')], ROOT, 'src')).toBe(false)
  expect(offered([file('a.ts'), folder('src')], ROOT, 'src/lib')).toBe(false)
  expect(offered([file('a.ts'), { root: '/other', path: 'b', folder: false }], ROOT, 'src')).toBe(
    false,
  )
})

test('moves keep the names; one already there is refused with a line', () => {
  const moves = movesInto([file('src/a.ts'), folder('lib')], 'app')
  expect(moves).toEqual([
    { from: 'src/a.ts', to: 'app/a.ts' },
    { from: 'lib', to: 'app/lib' },
  ])
  expect(collision(moves, new Set(['b.ts']), 'app')).toBeNull()
  expect(collision(moves, new Set(['a.ts']), 'app')).toBe("'a.ts' is already in 'app'.")
  expect(collision(moves, new Set(['a.ts', 'lib']), '')).toBe(
    "'a.ts' and 1 more are already in the project.",
  )
  expect(moveQuestion([file('src/a.ts')], 'src/app')).toBe("Move 'a.ts' into 'app'?")
  expect(moveQuestion([file('a'), file('b')], '')).toBe('Move 2 items into the project?')
})

test('a path typed at a prompt is quoted when it holds what a shell reads', () => {
  expect(shellQuoted('/p/src/a.ts')).toBe('/p/src/a.ts')
  expect(shellQuoted('/p/my file.ts')).toBe("'/p/my file.ts'")
  expect(shellQuoted("/p/it's")).toBe("'/p/it'\\''s'")
})
