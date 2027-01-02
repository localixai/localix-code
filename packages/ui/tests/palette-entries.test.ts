/**
 * The palette's list from what the workspace knows, before and after something is typed.
 */
import { describe, expect, test } from 'bun:test'

import type { PaletteSources } from '../src/palette/palette-entries.ts'
import { fileEntries, paletteList, syncEntries } from '../src/palette/palette-entries.ts'

const none = () => undefined
const sources: PaletteSources = {
  folder: '/w/shop',
  sessions: [1, 2, 3, 4, 5, 6].map((n) => ({
    id: `s${n}`,
    title: `Cart fix ${n}`,
    updatedAt: n,
    mark: { of: undefined, svg: n === 6 ? '<svg/>' : null },
  })),
  projects: [
    { path: '/w/shop', name: 'shop' },
    { path: '/w/blog', name: 'blog' },
  ],
  commands: [
    { id: 'new-chat', title: 'New Chat', icon: 'plus', run: none },
    { id: 'terminal', title: 'New Terminal', icon: 'terminal', run: none },
    { id: 'files', title: 'Show Files', icon: 'file', run: none },
  ],
  openSession: none,
  openProject: none,
  openFile: none,
}
const all = syncEntries(sources)
const titles = ({ sections }: ReturnType<typeof paletteList>) =>
  sections.map((section) => [section.title, section.entries.map((entry) => entry.title)])

describe('the palette', () => {
  test('before anything is typed: the newest chats, then the commands to start with', () => {
    expect(titles(paletteList(all, [], '', 'All'))).toEqual([
      ['Sessions', ['Cart fix 6', 'Cart fix 5', 'Cart fix 4', 'Cart fix 3', 'Cart fix 2']],
      ['Start', ['New Chat', 'New Terminal', 'Show Files']],
    ])
  })

  test('a chat is drawn by its agent’s mark, and as a plain chat before one has it', () => {
    const [first, second] = all.filter((entry) => entry.scope === 'Sessions')
    expect(first?.look).toEqual({ mark: { of: undefined, svg: '<svg/>' } })
    expect(second?.look).toEqual({ mark: { of: undefined, svg: null } })
  })

  test('the project open is no project to go to', () => {
    expect(all.filter((entry) => entry.scope === 'Projects').map((entry) => entry.title)).toEqual([
      'blog',
    ])
  })

  test('typed: the best alone (a tie keeps the newest chat), then a few of each scope; folders are not listed', () => {
    const files = fileEntries(sources, [
      { path: 'src/cart.ts', folder: false },
      { path: 'src', folder: true },
    ])
    expect(titles(paletteList(all, files, 'cart', 'All'))).toEqual([
      ['Top Hit', ['Cart fix 6']],
      ['Sessions', ['Cart fix 5', 'Cart fix 4', 'Cart fix 3', 'Cart fix 2']],
      ['Files', ['cart.ts']],
    ])
  })

  test('a file shows its folder beside its name', () => {
    const [file] = fileEntries(sources, [{ path: 'src/lib/cart.ts', folder: false }])
    expect([file?.title, file?.detail]).toEqual(['cart.ts', 'src/lib'])
  })

  test('a scope before typing lists its own', () => {
    expect(titles(paletteList(all, [], '', 'Commands'))).toEqual([
      ['Commands', ['New Chat', 'New Terminal', 'Show Files']],
    ])
  })
})

describe('the scopes while something is typed', () => {
  test('each counts what answers in it, and All counts every one', () => {
    const files = fileEntries(sources, [{ path: 'src/cart.ts', folder: false }])
    expect(paletteList(all, files, 'cart', 'All').counts).toEqual({
      All: 7,
      Sessions: 6,
      Files: 1,
      Commands: 0,
      Projects: 0,
    })
  })

  test('nothing typed counts nothing', () => {
    expect(paletteList(all, [], '  ', 'All').counts).toBeNull()
  })
})
