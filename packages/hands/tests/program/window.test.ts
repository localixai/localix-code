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
        '- - textbox "Field 0"',
        '- - textbox "Field 1"',
        '- … 7 more lines gone',
        '+ - text "Order 1042 is placed."',
      ].join('\n'),
    )
  })

  test('a list that is drawn anew has not changed but for what it says, which has its new refs', () => {
    const before = page(
      '- list "Chats" [e1]',
      '  - option "Anna Hi" [e2]',
      '  - option "Boris Hi" [e3]',
    )
    const now = page(
      '- list "Chats" [e1]',
      '  - option "Anna Hi" [e8]',
      '  - option "Boris Bye" [e9]',
    )
    expect(changed(before, now)).toBe(
      [
        '### Page: what has changed (untrusted content)',
        '    - option "Anna Hi" [e8]',
        '-   - option "Boris Hi"',
        '+   - option "Boris Bye" [e9]',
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

test('a label is told with what it is of, and not apart', () => {
  const state = page(
    '- text "Full name"',
    '- textbox "Full name" [e1]: Ada',
    '- text "Notes"',
    '- text "Notes"',
    '- text "City"',
    '- combobox "Country" [e2]',
  )
  expect(folded(state)).toBe(
    page(
      '- textbox "Full name" [e1]: Ada',
      '- text "Notes"',
      '- text "Notes"',
      '- text "City"',
      '- combobox "Country" [e2]',
    ),
  )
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

test('of a window nobody has read the lines about what was pressed are told; where that is gone, what the window is of', async () => {
  const rows = Array.from({ length: 30 }, (_, at) => ({ r: 'row', n: `Row ${at}`, e: `e${at}` }))
  let isOpen = true
  const app = {
    tree: () => [
      { r: 'tree', n: 'Sidebar', e: 'e90', k: rows },
      { r: 'heading', n: 'Clock' },
      ...(isOpen ? [{ r: 'button', n: 'Done', e: 'e91' }] : []),
      { r: 'text', n: 'All is set' },
    ],
    does: ({ ref }: { readonly ref: string }) => {
      if (ref === 'e91') isOpen = false
      return undefined
    },
  }
  const near = await programsOver({ Settings: app }).run("click('Row 20')")
  expect(near.state).toContain('row "Row 14"')
  expect(near.state).not.toContain('row "Row 13"')
  expect(near.state).toContain('more lines: look() tells them')
  const gone = await programsOver({ Settings: app }).run("click('Done')")
  expect(gone.state).toContain('heading "Clock"')
  expect(gone.state).toContain('All is set')
  expect(gone.state).not.toContain('row "Row 9"')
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
      '      - button "Pin" [e99]',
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
