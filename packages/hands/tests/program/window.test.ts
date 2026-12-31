/** The window a program ends in: what the program has changed there, and what of it is told where that is much, little or nothing. */
import { describe, expect, test } from 'bun:test'

import { changed, folded } from '../../src/program/window.ts'
import { chatApp, programsOver } from '../support/chat-app.ts'

const HEAD = '### Page (untrusted content)\nChats - app://chats'
const page = (...lines: readonly string[]): string => [HEAD, ...lines].join('\n')

describe('what has changed', () => {
  test('is told after the line it stands under, and what is gone by its first lines', () => {
    const before = page(
      '- heading "Order"',
      ...Array.from({ length: 9 }, (_, at) => `- textbox "Field ${at}" [e${at}]`),
    )
    const now = page('- heading "Order"', '- text "Order 1042 is placed."')
    expect(changed(before, now)).toBe(
      [
        '### Page: what has changed (untrusted content)',
        '  - heading "Order"',
        '- - textbox "Field 0" [e0]',
        '- - textbox "Field 1" [e1]',
        '- … 7 more lines gone',
        '+ - text "Order 1042 is placed."',
      ].join('\n'),
    )
  })

  test('where the keys go is no change of the window, and is said beside', () => {
    const before = page('- textbox "Message" [focused] [e1]', '- button "Send" [e2]')
    const now = page('- textbox "Message" [e1]', '- button "Send" [focused] [e2]')
    expect(changed(before, now)).toBe(
      '### Page: nothing has changed by it\nthe keys go to: - button "Send" [focused] [e2]',
    )
    expect(changed(before, before)).toBe('### Page: nothing has changed by it')
  })

  test('another window, or one that is all new, is told whole', () => {
    expect(
      changed(page('- text "a"'), '### Page (untrusted content)\nMail - app://mail\n- text "a"'),
    ).toBeNull()
    const many = Array.from({ length: 60 }, (_, at) => `- row "Mail ${at}" [e${at}]`)
    expect(changed(page('- text "a"'), page(...many))).toBeNull()
  })
})

test('a bar is one line, whatever stands in it', () => {
  const state = page(
    '- toolbar [e1]',
    '  - button "Back" [disabled] [e2]',
    '  - radio "list view" [checked] [e3]',
    '  - button [e4]',
    '  - textbox "Address" [e5]: example.com',
    '- text "Hello"',
    '- toolbar [e6]',
  )
  expect(folded(state)).toBe(
    page(
      '- toolbar [e1]: Back (off), list view (on), [e4], Address: example.com',
      '- text "Hello"',
      '- toolbar [e6]',
    ),
  )
})

test('what a program has changed is told against the window as the call before left it', async () => {
  const { app } = chatApp()
  const { run } = programsOver({ Chats: app })
  const first = await run("click('Boris')")
  expect(first.state).toContain('heading "Boris"')
  // It has printed, and says nothing of the window: the next is told against what it left all the same.
  expect((await run("click('Mute'); print(one('switch').on)")).state).toBeNull()
  const third = await run("click('Clara')")
  expect(third.state).toBe(
    [
      '### Page: what has changed (untrusted content)',
      '  - button "Pin"',
      '- - heading "Boris"',
      '+ - heading "Clara"',
    ].join('\n'),
  )
})

test('what the person has said yes to is told though the program has printed, unless it has looked itself', async () => {
  const { run } = programsOver({ Chats: chatApp().app })
  await run("click('Boris')")
  const program = "print('before'); fill('Message', 'hi'); click('Send', { asks: 'Send it?' })"
  const { report, state } = await run(program)
  expect(report).toBe('before')
  expect(state).toStartWith('### Page: ')
  expect((await run(`${program}; print(look())`)).state).toBeNull()
  expect((await run("print('only')")).state).toBeNull()
})
