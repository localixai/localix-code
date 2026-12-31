/**
 * The keys nobody holds come home to the chat's field: as the chat comes on the screen, as the window comes to the person, by a
 * press on the frame round it, and with the first letter typed at nothing. What holds them keeps them, a terminal written in
 * last has them back before the chat, and no finger's keyboard ever comes up by itself.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'

import { keysHome } from '../src/composer/keys-home.ts'
import { openPage } from './support/page.ts'

const page = openPage()
globalThis.requestAnimationFrame = (run) => page.requestAnimationFrame(run) as unknown as number
const realMatch = globalThis.matchMedia
const realFocus = document.hasFocus.bind(document)
const pointer = (coarse: boolean) => {
  globalThis.matchMedia = ((query: string) => ({
    matches: coarse && query.includes('coarse'),
  })) as unknown as typeof matchMedia
}
/** Whether the window is the person's. */
const theirs = (yes: boolean) => {
  document.hasFocus = () => yes
}

let stop = () => {}
let letGo = 0
afterEach(() => {
  stop()
  document.body.innerHTML = ''
  document.hasFocus = realFocus
  pointer(false)
})
afterAll(async () => {
  globalThis.matchMedia = realMatch
  await page.happyDOM.close()
})
pointer(false)

const WINDOW = `
  <input id="search">
  <div id="row" role="treeitem" tabindex="0">a.ts</div>
  <button id="fold">Fold</button>
  <textarea id="terminal"></textarea>
  <div class="lx-session">
    <p id="said">What the agent said</p>
    <div class="lx-composer">
      <div id="plan">Two of three done</div>
      <div class="lx-composer-field"><div id="field" contenteditable="true"></div></div>
      <div class="lx-composer-foot"><button id="send">Send</button><span id="gap"></span></div>
    </div>
  </div>`

const at = (id: string): HTMLElement => {
  const found = document.querySelector<HTMLElement>(`#${id}`)
  if (found === null) throw new Error(`no ${id}`)
  return found
}
const has = (): string => document.activeElement?.id ?? ''
const drawn = () => new Promise<void>((done) => void page.requestAnimationFrame(() => done()))

/** The window with a chat in it, what has the keys before the chat comes among them. */
function chat(before?: string): void {
  document.body.innerHTML = WINDOW
  if (before !== undefined) at(before).focus()
  const node = at('field')
  letGo = 0
  stop = keysHome(() => ({ node, focus: () => node.focus(), letGo: () => void (letGo += 1) }), true)
}

/** A press as the system's web view takes it: what holds no keys by a press leaves them with nobody. */
async function press(id: string): Promise<void> {
  const node = at(id)
  const send = (type: string) => {
    const event = new page.MouseEvent(type, { bubbles: true, cancelable: true, button: 0 })
    node.dispatchEvent(event as unknown as Event)
    return !event.defaultPrevented
  }
  node.dispatchEvent(new page.MouseEvent('pointerdown', { bubbles: true }) as unknown as Event)
  if (send('mousedown')) {
    if (node.matches('input, textarea, [contenteditable], [tabindex]')) node.focus()
    else (document.activeElement as HTMLElement | null)?.blur()
  }
  send('click')
  await drawn()
}

/** A key pressed where the keys are; whether the page let the system have it. */
function key(code: string, more: Partial<KeyboardEventInit> = {}): void {
  const letter = code.replace('Key', '').toLowerCase()
  const event = new page.KeyboardEvent('keydown', {
    key: letter,
    code,
    bubbles: true,
    cancelable: true,
    ...(more as object),
  })
  ;(document.activeElement ?? document.body).dispatchEvent(event as unknown as Event)
}

test('a chat that comes on the screen has the caret in its field', () => {
  chat()
  expect(has()).toBe('field')
})

test('in a window that is not theirs yet, it has them as the window comes to the person', () => {
  theirs(false)
  chat()
  expect(has()).toBe('')
  theirs(true)
  page.dispatchEvent(new page.Event('focus'))
  expect(has()).toBe('field')
})

test('what has the keys as the chat comes keeps them: a search, a list walked with the arrows', () => {
  for (const holder of ['search', 'row']) {
    chat(holder)
    expect(has()).toBe(holder)
    stop()
  }
})

test('a chat chosen in a list that shuts after it has the keys once that is gone', async () => {
  chat('search')
  at('search').remove()
  at('fold').dispatchEvent(
    new page.KeyboardEvent('keyup', { key: 'Enter', bubbles: true }) as never,
  )
  await drawn()
  expect(has()).toBe('field')
})

test('a press on the frame or on a button in it leaves the caret in the field', async () => {
  chat()
  for (const part of ['gap', 'send']) {
    at('field').blur()
    await press(part)
    expect([part, has()]).toEqual([part, 'field'])
  }
})

test('a press on what is read leaves the keys with nobody, so that it can be chosen and copied', async () => {
  for (const part of ['said', 'plan']) {
    chat()
    await press(part)
    expect([part, has()]).toEqual([part, ''])
    stop()
  }
})

test('a letter typed at nothing goes to the field, as a paste, an undo and Select All do', async () => {
  chat()
  const writes: readonly (readonly [string, Partial<KeyboardEventInit>])[] = [
    ['KeyH', {}],
    ['KeyH', { key: 'H', shiftKey: true }],
    ['KeyA', { key: 'ф' }],
    ['KeyE', { key: 'Dead', altKey: true }],
    ['KeyV', { metaKey: true }],
    ['KeyZ', { metaKey: true }],
    ['KeyA', { metaKey: true }],
  ]
  for (const [code, more] of writes) {
    await press('said')
    key(code, more)
    expect([code, more, has()]).toEqual([code, more, 'field'])
  }
})

test('any other key typed at nothing is not the field’s', async () => {
  chat()
  const others: readonly (readonly [string, Partial<KeyboardEventInit>])[] = [
    ['Space', { key: ' ' }],
    ['Enter', { key: 'Enter' }],
    ['ArrowDown', { key: 'ArrowDown' }],
    ['Escape', { key: 'Escape' }],
    ['KeyC', { metaKey: true }],
    ['KeyF', { metaKey: true }],
    ['KeyA', { ctrlKey: true }],
  ]
  for (const [code, more] of others) {
    await press('said')
    key(code, more)
    expect([code, has()]).toEqual([code, ''])
  }
})

test('a letter never takes the place of words that were chosen in the field before', async () => {
  chat()
  await press('gap')
  expect(letGo).toBe(0)
  await press('said')
  key('KeyH')
  expect([has(), letGo]).toEqual(['field', 1])
  key('KeyH')
  expect(letGo).toBe(1)
})

test('a space goes on with what is written, and begins nothing', async () => {
  chat()
  at('field').textContent = 'one'
  await press('said')
  key('Space', { key: ' ' })
  expect(has()).toBe('field')
})

test('with words of the conversation chosen, Select All is asked of them', async () => {
  chat()
  await press('said')
  document.getSelection()?.selectAllChildren(at('said'))
  key('KeyA', { metaKey: true })
  expect(has()).toBe('')
  key('KeyH')
  expect(has()).toBe('field')
})

const taken = (event: Event) => event.preventDefault()

test('words chosen in the conversation are chosen still as the person comes back from another app', async () => {
  chat()
  await press('said')
  document.getSelection()?.selectAllChildren(at('said'))
  page.dispatchEvent(new page.Event('focus'))
  expect(has()).toBe('')
  document.getSelection()?.collapseToEnd()
  page.dispatchEvent(new page.Event('focus'))
  expect(has()).toBe('field')
})

test('what opens over the frame has its presses, and the keys by them', async () => {
  chat()
  const panel = document.createElement('div')
  panel.className = 'lx-popover'
  panel.innerHTML = '<input id="models">'
  document.querySelector('.lx-composer-foot')?.append(panel)
  await press('models')
  expect(has()).toBe('models')
})

test('a card that was opened by a press is open still as the person comes back from another app', async () => {
  chat()
  await press('fold')
  const card = document.createElement('div')
  card.className = 'lx-popover'
  document.body.append(card)
  // The field taking the caret would be the focus gone elsewhere, which shuts the card (`popover.tsx`).
  page.dispatchEvent(new page.Event('focus'))
  expect(has()).toBe('')
  // Who writes is done with the card.
  key('KeyH')
  expect(has()).toBe('field')
  await press('said')
  card.remove()
  page.dispatchEvent(new page.Event('focus'))
  expect(has()).toBe('field')
})

test('a key somebody has taken goes nowhere else', async () => {
  chat()
  await press('said')
  document.body.addEventListener('keydown', taken)
  key('KeyH')
  document.body.removeEventListener('keydown', taken)
  expect(has()).toBe('')
})

test('a terminal written in last has the keys back, until the chat is pressed', async () => {
  chat()
  await press('terminal')
  await press('fold')
  key('KeyL')
  expect(has()).toBe('terminal')
  await press('said')
  key('KeyL')
  expect(has()).toBe('field')
})

test('under a dialog the field takes nothing', async () => {
  chat()
  await press('said')
  const dialog = document.createElement('div')
  dialog.setAttribute('aria-modal', 'true')
  document.body.append(dialog)
  key('KeyH')
  expect(has()).toBe('')
})

test('under a finger the field waits for a tap of its own', async () => {
  pointer(true)
  chat()
  expect(has()).toBe('')
  await press('gap')
  key('KeyH')
  expect(has()).toBe('')
})
