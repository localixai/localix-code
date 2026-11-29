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
