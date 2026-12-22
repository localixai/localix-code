/**
 * The workspace on a phone: the history's steps that Back retraces, the sheet
 * a document rises in over the chat, the top line's words, and Enter on a touch keyboard.
 */
import { describe, expect, test } from 'bun:test'

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import type { TerminalEntry } from '@localix-code/contracts'
import { UNTOLD } from '@localix-code/contracts'

import { entersSend } from '../src/composer/composer-keys.ts'
import type { GitFile } from '../src/files/shapes.ts'
import { NO_DOCS, opened } from '../src/workspace/docs.ts'
import { depthMark, depthOf, shutBy } from '../src/workspace/phone-back.ts'
import { scopeDrawerTerminals } from '../src/workspace/phone-drawer-lists.tsx'
import {
  closePhoneSheet,
  pageDoc,
  staysOpenOnPhone,
  stepOf,
  stepsOrder,
} from '../src/workspace/phone-work.ts'
import { TitleLine } from '../src/workspace/title-line.tsx'

/** A file changed in the work tree and not staged. */
const tracked = (path: string): GitFile => ({ path, index: 'unmodified', worktree: 'modified' })

const terminalEntry = (id: string): TerminalEntry => ({
  id,
  cwd: '/w/shop',
  folder: null,
  title: null,
  program: 'zsh',
  state: null,
  end: null,
  cols: 80,
  rows: 24,
  told: UNTOLD,
})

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

  test('the top line on a chat names nothing; an app page names itself after Back', () => {
    const baseLine = {
      drawer: { open: false, toggle: () => undefined },
      start: () => undefined,
      events: [],
      alert: false,
      finder: { current: null },
    }
    const chat = renderToStaticMarkup(createElement(TitleLine, { ...baseLine, page: null }))
    expect(chat).toContain('aria-label="Show the sidebar"')
    expect(chat).toContain('aria-label="New Session"')
    expect(chat).not.toContain('lx-line-name')
    expect(chat).not.toContain('lx-line-place')
    const settings = renderToStaticMarkup(
      createElement(TitleLine, {
        ...baseLine,
        start: null,
        page: { title: 'Computers', place: 'Settings', back: () => undefined },
      }),
    )
    expect(settings).toContain('aria-label="Back"')
    expect(settings).toContain('Computers')
    expect(settings).toContain('Settings')
    expect(settings).not.toContain('Show the sidebar')
  })
})

describe('phone sheet close and per-session terminal scoping', () => {
  test('dismissing a transient sheet closes its doc while keeping live tools open in the session', () => {
    const transient = [
      { kind: 'file' as const, path: 'notes.md' },
      { kind: 'diff' as const, path: 'login.ts' },
      { kind: 'compare' as const, id: 'c1', title: 'Turn 1' },
      { kind: 'board' as const },
    ]
    const live = [
      { kind: 'terminal' as const, id: 't1' },
      { kind: 'page' as const, id: 'p1', url: 'https://localhost:3000' },
    ]
    for (const doc of transient) {
      expect(staysOpenOnPhone(doc)).toBe(false)
      const closed: string[] = []
      let returned = 0
      closePhoneSheet(doc, { close: (key) => closed.push(key) }, { toChat: () => (returned += 1) })
      expect(closed).toHaveLength(1)
      expect(returned).toBe(1)
    }
    for (const doc of live) {
      expect(staysOpenOnPhone(doc)).toBe(true)
      const closed: string[] = []
      let returned = 0
      closePhoneSheet(doc, { close: (key) => closed.push(key) }, { toChat: () => (returned += 1) })
      expect(closed).toEqual([])
      expect(returned).toBe(1)
    }
  })

  test('drawer terminals stay strictly scoped to the active session', () => {
    const list = [terminalEntry('t-a'), terminalEntry('t-b'), terminalEntry('t-desktop')]
    const sessionA = opened(NO_DOCS, { kind: 'terminal', id: 't-a' })
    const sessionB = opened(NO_DOCS, { kind: 'terminal', id: 't-b' })

    expect(scopeDrawerTerminals(list, sessionA)?.map((each) => each.id)).toEqual(['t-a'])
    expect(scopeDrawerTerminals(list, sessionB)?.map((each) => each.id)).toEqual(['t-b'])
    expect(scopeDrawerTerminals(list, NO_DOCS)).toEqual([])
    expect(scopeDrawerTerminals(null, sessionA)).toBeNull()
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
    expect(stepsOrder(changed.map(tracked), false)).toEqual([
      'src/auth/legacy.ts',
      'src/auth/login.ts',
      'src/a.ts',
      'notes.md',
    ])
  })

  test('numbers in names count as the list counts them, and the staged ones come first', () => {
    const files: GitFile[] = [
      tracked('img10.png'),
      tracked('img2.png'),
      { path: 'new.ts', index: 'untracked', worktree: 'untracked' },
      { path: 'ready.ts', index: 'modified', worktree: 'unmodified' },
      { path: 'both.ts', index: 'modified', worktree: 'modified' },
      { path: 'torn.ts', index: 'conflicted', worktree: 'conflicted' },
    ]
    expect(stepsOrder(files, false)).toEqual([
      'torn.ts',
      'both.ts',
      'ready.ts',
      'img2.png',
      'img10.png',
      'new.ts',
    ])
  })

  test('as a flat list the files go by their whole paths, as the Git view’s list does', () => {
    const files = ['src/z.ts', 'a.ts', 'src/auth/b.ts'].map(tracked)
    expect(stepsOrder(files, true)).toEqual(['a.ts', 'src/auth/b.ts', 'src/z.ts'])
  })

  test('‹ and › step to the previous and the next file, wrapping, and say where it stands', () => {
    const changed = ['a.ts', 'b.ts', 'c.ts']
    expect(stepOf(changed, 'b.ts', 1)).toEqual({ at: 2, to: 'c.ts' })
    expect(stepOf(changed, 'c.ts', 1)).toEqual({ at: 3, to: 'a.ts' })
    expect(stepOf(changed, 'a.ts', -1)).toEqual({ at: 1, to: 'c.ts' })
    expect(stepOf(changed, 'gone.ts', 1)).toBeNull()
  })
})
