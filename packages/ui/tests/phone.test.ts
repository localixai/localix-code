/**
 * The workspace on a phone: the history's steps that Back retraces, the sheet
 * a document rises in over the chat, the top line's words, and Enter on a touch keyboard.
 */
import { describe, expect, test } from 'bun:test'

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import type { HarnessView, SessionRow, TerminalEntry } from '@localix-code/contracts'
import { harnessId, UNTOLD } from '@localix-code/contracts'

import { HarnessIcon } from '../src/controls/harness-icon.tsx'
import { entersSend } from '../src/composer/composer-keys.ts'
import { NO_DOCS, opened } from '../src/workspace/docs.ts'
import { depthMark, depthOf, shutBy } from '../src/workspace/phone-back.ts'
import { scopeDrawerTerminals } from '../src/workspace/phone-drawer-lists.tsx'
import {
  closePhoneSheet,
  pageDoc,
  phoneTitleOf,
  staysOpenOnPhone,
  stepOf,
  treeOrder,
} from '../src/workspace/phone-work.ts'
import { TitleLine } from '../src/workspace/title-line.tsx'

/** A chat's route, as the store keeps it. */
const route = (session: string) => ({ kind: 'session', session }) as never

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

  test('the top line names the session, its agent mark once started, its project and its computer', () => {
    const hid = harnessId('claude')
    if (hid === null) throw new Error('invalid harness id')
    const harnesses: readonly HarnessView[] = [
      {
        id: hid,
        name: 'Claude Code',
        state: 'ready',
        icon: '<svg/>',
        source: 'installed',
        removable: true,
        signIn: [],
      },
    ]
    const sessions = [
      { id: 's1', title: 'Fix login', cwd: '/w/shop', harness: { id: hid, name: 'Claude Code' } },
    ] as unknown as readonly SessionRow[]
    const at = {
      view: { sessions, connection: { harnesses } },
      folder: '/w/shop',
      machine: 'Studio',
    }
    expect(phoneTitleOf({ ...at, route: route('s1') })).toEqual({
      title: 'Fix login',
      place: 'shop · Studio',
      fresh: false,
      harness: { name: 'Claude Code', icon: '<svg/>' },
    })
    // Before a chat starts, title is New Session with no agent harness mark.
    expect(phoneTitleOf({ ...at, route: { kind: 'home' }, machine: undefined })).toEqual({
      title: 'New Session',
      place: 'shop',
      fresh: true,
      harness: null,
    })

    const baseLine = {
      place: 'shop · Studio',
      drawer: { open: false, toggle: () => undefined },
      start: () => undefined,
      events: [],
      alert: false,
      finder: { current: null },
    }
    const startedHtml = renderToStaticMarkup(
      createElement(TitleLine, {
        ...baseLine,
        title: 'Fix login',
        lead: createElement(HarnessIcon, { svg: null, name: 'Claude Code', size: 14 }),
      }),
    )
    expect(startedHtml).toContain('Fix login')
    expect(startedHtml).toContain('lx-harness-icon')
    expect(startedHtml).toContain('aria-label="New Session"')
    const draftHtml = renderToStaticMarkup(
      createElement(TitleLine, { ...baseLine, title: 'New Session', lead: null, start: null }),
    )
    expect(draftHtml).toContain('New Session')
    expect(draftHtml).not.toContain('lx-harness-icon')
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

  test('drawer terminals stay scoped to the active session without leaking other sessions’ terminals', () => {
    const list = [terminalEntry('t-a'), terminalEntry('t-b'), terminalEntry('t-cli')]
    const sessionA = opened(NO_DOCS, { kind: 'terminal', id: 't-a' })
    const sessionB = opened(NO_DOCS, { kind: 'terminal', id: 't-b' })
    const all = [sessionA, sessionB]

    const inA = scopeDrawerTerminals(list, sessionA, all)
    expect(inA.own?.map((each) => each.id)).toEqual(['t-a'])
    expect(inA.computer.map((each) => each.id)).toEqual(['t-cli'])

    const inB = scopeDrawerTerminals(list, sessionB, all)
    expect(inB.own?.map((each) => each.id)).toEqual(['t-b'])
    expect(inB.computer.map((each) => each.id)).toEqual(['t-cli'])

    const inEmpty = scopeDrawerTerminals(list, NO_DOCS, all)
    expect(inEmpty.own).toEqual([])
    expect(inEmpty.computer.map((each) => each.id)).toEqual(['t-cli'])

    expect(scopeDrawerTerminals(null, sessionA, all)).toEqual({ own: null, computer: [] })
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
