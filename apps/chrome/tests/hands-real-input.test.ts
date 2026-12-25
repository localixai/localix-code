/**
 * Real keys and a real pointer, as the debugger is told them: a chord's modifiers and code, the
 * editing command a Mac gives it, a capital with Shift, text a key a character or all at once; a
 * press in the order a person's has, and both kinds of drag.
 */
import { describe, expect, test } from 'bun:test'

import { HeldTabs } from '../src/hands/held-tabs.ts'
import { chordOf, pressChord, typeText } from '../src/hands/real-keys.ts'
import { drag, press } from '../src/hands/real-pointer.ts'
import { fakeDebug, until } from './support/fake-debug.ts'

const held = async () => {
  const fake = fakeDebug()
  const hold = await new HeldTabs(fake.debug, async () => 'https://x.test/').hold(1)
  if (hold === null) throw new Error('not held')
  return { ...fake, hold }
}

describe('a chord', () => {
  test('is read into its key and the ones held with it', () => {
    expect(chordOf('Ctrl+Shift+K', false)).toMatchObject({
      modifiers: 10,
      key: { code: 'KeyK', vk: 75 },
    })
    expect(chordOf('esc', false).key.key).toBe('Escape')
    expect(chordOf('+', false).key).toMatchObject({ key: '+', code: 'Equal' })
    expect(chordOf('Ctrl++', false)).toMatchObject({ modifiers: 2, key: { key: '+' } })
    expect(chordOf('F5', false).key).toMatchObject({ code: 'F5', vk: 116 })
    expect(() => chordOf('Entr', false)).toThrow('there is no key "Entr"')
    expect(() => chordOf('Hyper+K', false)).toThrow('"Hyper" holds no key down')
  })

  test('an editing one is the Mac’s own there, with its command', async () => {
    const { hold, of } = await held()
    await pressChord(hold.send, 'Ctrl+A', true)
    expect(of('Input.dispatchKeyEvent')[0]).toMatchObject({
      type: 'rawKeyDown',
      modifiers: 4,
      commands: ['selectAll'],
    })
    expect(chordOf('Ctrl+A', false).modifiers).toBe(2)
    expect(chordOf('Ctrl+B', true).modifiers).toBe(2)
  })

  test('one that pastes is refused, and no key reaches the page', async () => {
    const { hold, of } = await held()
    for (const chord of ['Ctrl+V', 'Cmd+V', 'Ctrl+Shift+v', 'Shift+Insert'])
      for (const mac of [true, false])
        expect(await pressChord(hold.send, chord, mac).catch(String)).toContain('own clipboard')
    expect(of('Input.dispatchKeyEvent')).toEqual([])
    await pressChord(hold.send, 'v', false)
    expect(of('Input.dispatchKeyEvent')).toHaveLength(2)
  })

  test('a letter with Shift types its capital, a key with no text types none', async () => {
    const { hold, of } = await held()
    await pressChord(hold.send, 'Shift+a', false)
    await pressChord(hold.send, 'ArrowDown', false)
    const [a, , down] = of('Input.dispatchKeyEvent')
    expect(a).toMatchObject({ type: 'keyDown', key: 'A', text: 'A' })
    expect(down).toMatchObject({ type: 'rawKeyDown', key: 'ArrowDown' })
    expect(down).not.toHaveProperty('text')
  })
})

describe('text', () => {
  test('goes in a key a character, or all at once', async () => {
    const { hold, of } = await held()
    await typeText(hold.send, 'a!', true)
    expect(of('Input.dispatchKeyEvent')).toMatchObject([
      { type: 'keyDown', key: 'a', code: 'KeyA', text: 'a' },
      { type: 'keyUp', key: 'a' },
      { type: 'keyDown', key: '!', code: 'Digit1', windowsVirtualKeyCode: 49, text: '!' },
      { type: 'keyUp', key: '!' },
    ])
    await typeText(hold.send, 'Привет\nмир', false)
    expect(of('Input.insertText')).toEqual([{ text: 'Привет\nмир' }])
  })
})

/** The kinds of events sent, in order. */
const kinds = (params: unknown[]) => params.map((one) => (one as { type: string }).type)

describe('the pointer', () => {
  test('comes to the place, then presses; a double one is told as the second', async () => {
    const { hold, of } = await held()
    await press(hold, { x: 5, y: 6 }, { times: 2 })
    const events = of('Input.dispatchMouseEvent')
    expect(kinds(events)).toEqual([
      'mouseMoved',
      'mousePressed',
      'mouseReleased',
      'mousePressed',
      'mouseReleased',
    ])
    expect(events.at(-1)).toMatchObject({ x: 5, y: 6, button: 'left', clickCount: 2 })
  })

  test('drags by its own moves where the page follows them', async () => {
    const { hold, of } = await held()
    await drag(hold, { x: 0, y: 0 }, { x: 120, y: 0 })
    const events = of('Input.dispatchMouseEvent')
    expect(kinds(events).at(0)).toBe('mouseMoved')
    expect(kinds(events).at(1)).toBe('mousePressed')
    expect(events.at(-1)).toMatchObject({ type: 'mouseReleased', x: 120 })
    expect(of('Input.dispatchDragEvent')).toEqual([])
    expect(of('Input.setInterceptDrags')).toEqual([{ enabled: true }, { enabled: false }])
  })

  test("brings the browser's own drag to its target by the drag's events", async () => {
    const { hold, of, tell } = await held()
    const done = drag(hold, { x: 0, y: 0 }, { x: 120, y: 9 })
    await until(() => kinds(of('Input.dispatchMouseEvent')).includes('mousePressed'))
    tell(1, 'Input.dragIntercepted', { data: { items: [], dragOperationsMask: 1 } })
    await done
    expect(kinds(of('Input.dispatchDragEvent'))).toEqual(['dragEnter', 'dragOver', 'drop'])
    expect(of('Input.dispatchDragEvent').at(-1)).toMatchObject({ x: 120, y: 9 })
  })
})
