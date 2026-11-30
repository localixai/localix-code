//! The board bundle preserves the person's edits and sends native board actions.
import { expect, test } from 'bun:test'
import { Window } from 'happy-dom'

test('cards stay keyed across frames and the inspector keeps a draft while the agent writes', async () => {
  const window = new Window({ settings: { disableJavaScriptEvaluation: false } })
  const { document } = window
  const actions = []
  window.ipc = { postMessage: (text) => actions.push(text) }
  const read = (file) => Bun.file(new URL(`../../../src/${file}`, import.meta.url)).text()
  const flush = () => new Promise((resolve) => setTimeout(resolve, 32))
  const card = { id: 'c1', title: 'Fix & verify <b>docs</b>', column: 'review', note: 'Original',
    history: [], result: 'Checked by the agent' }
  const state = { project: 'Demo', key: 'b1', limit: 1, now: 42, cards: [card], agents: [] }
  const find = (selector) => {
    const node = document.querySelector(selector)
    expect(node, selector).not.toBeNull()
    return node
  }
  const type = (node, value) => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), 'value').set.call(node, value)
    node.dispatchEvent(new window.Event('input', { bubbles: true }))
  }
  const key = (node, value, flags) => node.dispatchEvent(new window.KeyboardEvent('keydown',
    { key: value, bubbles: true, cancelable: true, ...flags }))
  try {
    document.body.innerHTML = '<div id="board"></div>'
    window.eval((await Promise.all(['page/kit.js', 'board/board.bundle.js'].map(read))).join(''))
    window.B(state)
    await flush()
    expect(actions[0]).toBe('r 0 0')
    const item = find('.card[data-id="c1"]')
    expect(item.querySelector('.t').textContent).toBe(card.title)
    expect(item.querySelector('.t b')).toBeNull()
    item.focus()
    key(item, 'Enter')
    await flush()
    const note = find('textarea[aria-label=Note]')
    note.focus()
    type(note, 'Personal draft')
    window.B({ ...state, cards: [{ ...card, note: 'Agent edit' }] })
    await flush()
    expect(find('.card[data-id="c1"]')).toBe(item)
    expect(find('textarea[aria-label=Note]')).toBe(note)
    expect(document.activeElement).toBe(note)
    expect(note.value).toBe('Personal draft')
    note.blur()
    expect(actions.at(-1)).toBe('k{"op":"edit","card":"c1","note":"Personal draft"}')
    const add = find('#add')
    type(add, 'New card')
    key(add, 'Enter')
    expect(actions.at(-1)).toBe('k{"op":"add","title":"New card","to":"backlog"}')
    key(item, 'ArrowRight', { altKey: true })
    expect(actions.at(-1)).toBe('k{"op":"move","card":"c1","to":"done"}')
  } finally {
    await window.happyDOM.close()
  }
})

test('inside a work session the board lists that session until its filter is taken off', async () => {
  const window = new Window({ settings: { disableJavaScriptEvaluation: false } })
  const { document } = window
  window.ipc = { postMessage: () => {} }
  const read = (file) => Bun.file(new URL(`../../../src/${file}`, import.meta.url)).text()
  const flush = () => new Promise((resolve) => setTimeout(resolve, 32))
  const card = (id, session) => ({ id, title: `Card ${id}`, column: 'todo', history: [], ...(session && { session }) })
  const state = { project: 'Demo', key: 'b1', limit: 1, now: 42, agents: [],
    cards: [card('c1', 2), card('c2', 3), card('c3')], session: { id: 2, name: 'Work Session 2' } }
  const shown = () => [...document.querySelectorAll('.card[data-id]')].map((node) => node.dataset.id)
  try {
    document.body.innerHTML = '<div id="board"></div>'
    window.eval((await Promise.all(['page/kit.js', 'board/board.bundle.js'].map(read))).join(''))
    window.B(state)
    await flush()
    // On by default: only this session's cards.
    expect(shown()).toEqual(['c1'])
    const button = document.querySelector('button[aria-label="This Session Only"]')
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
    await window.happyDOM.close()
  }
})
