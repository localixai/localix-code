//! The board bundle preserves the person's edits and sends native board actions.
import { expect, test } from 'bun:test'
import { all, one, open, source, sure, type Page } from '../test-page'
import type { Card, Frame } from './model'

type BoardPage = Page<{ B: (frame: Frame) => void }>

const flush = () => new Promise((resolve) => setTimeout(resolve, 32))

/** The board's page as the app loads it: the kit, then the bundle, painting into `#board`. */
async function board(window: BoardPage) {
  window.document.body.innerHTML = '<div id="board"></div>'
  window.eval((await Promise.all(['page/kit.js', 'board/board.bundle.js'].map(source))).join(''))
}

/** Types `value` into a field as the person would, so React hears it. */
function type(window: BoardPage, node: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const setter = sure(Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), 'value')?.set, 'the value setter')
  setter.call(node, value)
  node.dispatchEvent(new window.Event('input', { bubbles: true }))
}

/** The element `selector` names, asserted there as the test reads it. */
function find<T extends Element = HTMLElement>(document: Document, selector: string): T {
  const node = document.querySelector<T>(selector)
  expect(node, selector).not.toBeNull()
  return sure(node, selector)
}

function key(window: BoardPage, node: Element, value: string, flags?: KeyboardEventInit) {
  node.dispatchEvent(new window.KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true, ...flags }))
}

test('cards stay keyed across frames and the inspector keeps a draft while the agent writes', async () => {
  const { window, close } = open<{ B: (frame: Frame) => void }>()
  const { document } = window
  const actions: string[] = []
  window.ipc = { postMessage: (text) => actions.push(text) }
  const card: Card = { id: 'c1', title: 'Fix & verify <b>docs</b>', column: 'review', note: 'Original',
    history: [], result: 'Checked by the agent' }
  const state: Frame = { project: 'Demo', key: 'b1', limit: 1, now: 42, cards: [card], agents: [] }
  try {
    await board(window)
    window.B(state)
    await flush()
    expect(actions[0]).toBe('r 0 0')
    const item = find(document, '.card[data-id="c1"]')
    expect(one(item, '.t').textContent).toBe(card.title)
    expect(item.querySelector('.t b')).toBeNull()
    item.focus()
    key(window, item, 'Enter')
    await flush()
    const note = find<HTMLTextAreaElement>(document, 'textarea[aria-label=Note]')
    note.focus()
    type(window, note, 'Personal draft')
    window.B({ ...state, cards: [{ ...card, note: 'Agent edit' }] })
    await flush()
    expect(find(document, '.card[data-id="c1"]')).toBe(item)
    expect(find(document, 'textarea[aria-label=Note]')).toBe(note)
    expect(document.activeElement).toBe(note)
    expect(note.value).toBe('Personal draft')
    note.blur()
    expect(actions.at(-1)).toBe('k{"op":"edit","card":"c1","note":"Personal draft"}')
    const add = find<HTMLInputElement>(document, '#add')
    type(window, add, 'New card')
    key(window, add, 'Enter')
    expect(actions.at(-1)).toBe('k{"op":"add","title":"New card","to":"backlog"}')
    key(window, item, 'ArrowRight', { altKey: true })
    expect(actions.at(-1)).toBe('k{"op":"move","card":"c1","to":"done"}')
  } finally {
    await close()
  }
})

test('the board says which card it shows, so the project’s chats offer it, and when it shows none', async () => {
  const { window, close } = open<{ B: (frame: Frame) => void }>()
  const { document } = window
  const actions: string[] = []
  window.ipc = { postMessage: (text) => actions.push(text) }
  const card: Card = { id: 'c4', title: 'Fix the login', column: 'doing', history: [] }
  try {
    await board(window)
    window.B({ project: 'Demo', key: 'b1', limit: 1, now: 42, cards: [card], agents: [] })
    await flush()
    expect(actions.filter((action) => action.includes('"open"'))).toEqual([])
    const item = find(document, '.card[data-id="c4"]')
    item.focus()
    key(window, item, 'Enter')
    await flush()
    expect(actions.at(-1)).toBe('k{"op":"open","card":"c4"}')
    key(window, find(document, 'textarea[aria-label=Note]'), 'Escape')
    await flush()
    expect(actions.at(-1)).toBe('k{"op":"open","card":null}')
  } finally {
    await close()
  }
})

test('inside a work session the board lists that session until its filter is taken off', async () => {
  const { window, close } = open<{ B: (frame: Frame) => void }>()
  const { document } = window
  window.ipc = { postMessage: () => {} }
  const card = (id: string, session?: number): Card =>
    ({ id, title: `Card ${id}`, column: 'todo', history: [], ...(session && { session }) })
  const state: Frame = { project: 'Demo', key: 'b1', limit: 1, now: 42, agents: [],
    cards: [card('c1', 2), card('c2', 3), card('c3')], session: { id: 2, name: 'Work Session 2' } }
  const shown = () => all(document, '.card[data-id]').map((node) => node.dataset.id)
  try {
    await board(window)
    window.B(state)
    await flush()
    // On by default: only this session's cards.
    expect(shown()).toEqual(['c1'])
    const button = one(document, 'button[aria-label="This Session Only"]')
    expect(button.getAttribute('aria-pressed')).toBe('true')
    button.click()
    await flush()
    expect(shown()).toEqual(['c1', 'c2', 'c3'])
    expect(button.getAttribute('aria-pressed')).toBe('false')
    // A frame of the same session keeps it off; coming into another session puts it back on.
    window.B({ ...state, now: 50 })
    await flush()
    expect(shown()).toEqual(['c1', 'c2', 'c3'])
    window.B({ ...state, session: { id: 3, name: 'Work Session 3' } })
    await flush()
    expect(shown()).toEqual(['c2'])
    // Out of every session the board is whole and offers no filter.
    window.B({ ...state, session: null })
    await flush()
    expect(shown()).toEqual(['c1', 'c2', 'c3'])
    expect(document.querySelector('button[aria-label="This Session Only"]')).toBeNull()
  } finally {
    await close()
  }
})

test('a waiting card runs with an agent in a terminal or in a chat of the person’s', async () => {
  const { window, close } = open<{ B: (frame: Frame) => void }>()
  const actions: string[] = []
  window.ipc = { postMessage: (text) => actions.push(text) }
  const card: Card = { id: 'c3', title: 'Add a promo code', column: 'todo', note: '', history: [] }
  const state: Frame = { project: 'Demo', key: 'b1', limit: 1, now: 42, cards: [card],
    agents: [{ id: 'codex', name: 'Codex' }] }
  try {
    await board(window)
    window.B(state)
    await flush()
    const run = find(window.document, '.card[data-id="c3"] .quick')
    run.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
    const menu = sure(actions.findLast((text) => text.startsWith('m ')), 'the menu')
    const labels = [...menu.matchAll(/"label":"([^"]+)"/g)].map((match) => match[1])
    expect(labels).toEqual(['Codex', 'In a Chat'])
    expect(menu).toContain('{"line":true}')
    window.chosen(1)
    expect(actions.at(-1)).toBe('k{"op":"run","card":"c3","agent":"chat"}')
  } finally {
    await close()
  }
})
