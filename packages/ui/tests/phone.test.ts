/**
 * The workspace on a phone: the history's steps that Back retraces, the sheet
 * a document rises in over the chat, the top line's words, and Enter on a touch keyboard.
 */
import { describe, expect, test } from 'bun:test'

import type { SessionRow } from '@localix-code/contracts'

import { entersSend } from '../src/composer/composer-keys.ts'
import { depthMark, depthOf, shutBy } from '../src/workspace/phone-back.ts'
import { pageDoc, phoneTitleOf, stepOf, treeOrder } from '../src/workspace/phone-work.ts'

/** A chat's route, as the store keeps it. */
const route = (session: string) => ({ kind: 'session', session }) as never

describe('Back on a phone', () => {
  test('only the history’s own steps, made by this load of the page, are read as depth', () => {
    expect(depthOf(depthMark(2))).toBe(2)
    expect(depthOf({ lxDepth: 2 })).toBe(0)
    expect(depthOf({ ...depthMark(2), lxDepthLoad: 'a load before a reload' })).toBe(0)
    expect(depthOf(null)).toBe(0)
    expect(depthOf({ ...depthMark(2), lxDepth: 'x' })).toBe(0)
    expect(depthOf(depthMark(-1))).toBe(0)
  })

  test('Back shuts the sheet over the drawer first, and the drawer a step further', () => {
    const shut: string[] = []
    const layer = (name: string, open: boolean) => ({ open, close: () => shut.push(name) })
    const layers = [layer('drawer', true), layer('sheet', true)]
    for (const each of shutBy(layers, 1)) each.close()
    expect(shut).toEqual(['sheet'])
    shut.length = 0
    for (const each of shutBy(layers, 0)) each.close()
    expect(shut).toEqual(['sheet', 'drawer'])
  })

  test('a layer that is shut takes no step', () => {
    const layers = [
      { open: false, close: () => undefined },
      { open: true, close: () => undefined },
    ]
    expect(shutBy(layers, 0)).toHaveLength(1)
    expect(shutBy(layers, 1)).toHaveLength(0)
  })
})

describe('the page over the chat', () => {
  const docs = { docs: [{ kind: 'file' as const, path: 'a.ts' }], front: 'f:a.ts' }

  test('a document in front of the chat is the page; the chat in front shows none', () => {
    expect(pageDoc(docs, false)).toEqual({ kind: 'file', path: 'a.ts' })
    expect(pageDoc(docs, true)).toBeNull()
    expect(pageDoc({ docs: [], front: null }, false)).toBeNull()
  })

  test('the top line names the chat, its project and its machine', () => {
    const sessions = [
      { id: 's1', title: 'Fix login', cwd: '/w/shop' },
    ] as unknown as readonly SessionRow[]
    const at = { view: { sessions }, folder: '/w/shop', machine: 'Studio' }
    expect(phoneTitleOf({ ...at, route: route('s1') })).toMatchObject({
      title: 'Fix login',
      place: 'shop · Studio',
    })
    // A chat not sent yet is a new chat on a phone, as its top line always said.
    expect(phoneTitleOf({ ...at, route: { kind: 'home' }, machine: undefined })).toMatchObject({
      title: 'New chat',
      place: 'shop',
    })
  })
})

describe('Enter on a touch keyboard', () => {
  test('breaks a line whatever the setting; the round button sends', () => {
    expect(entersSend(true, true)).toBe(false)
    expect(entersSend(true, false)).toBe(true)
    expect(entersSend(false, false)).toBe(false)
  })
})

describe('a diff page’s steps', () => {
  test('the changed files stand as the Git view lists them: a folder’s files first', () => {
    const changed = ['notes.md', 'src/auth/login.ts', 'src/a.ts', 'src/auth/legacy.ts']
    expect(changed.toSorted(treeOrder)).toEqual([
      'src/auth/legacy.ts',
      'src/auth/login.ts',
      'src/a.ts',
      'notes.md',
    ])
  })

  test('‹ and › step to the previous and the next file, wrapping, and say where it stands', () => {
    const changed = ['a.ts', 'b.ts', 'c.ts']
    expect(stepOf(changed, 'b.ts', 1)).toEqual({ at: 2, to: 'c.ts' })
    expect(stepOf(changed, 'c.ts', 1)).toEqual({ at: 3, to: 'a.ts' })
    expect(stepOf(changed, 'a.ts', -1)).toEqual({ at: 1, to: 'c.ts' })
    expect(stepOf(changed, 'gone.ts', 1)).toBeNull()
  })
})
