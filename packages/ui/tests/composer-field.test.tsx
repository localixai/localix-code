/**
 * The composer field's pure-CSS grid sizer: mirrors typed text (reserving a line for trailing
 * newlines) without running JS `scrollHeight` measurements or mutating inline height / `scrollTop`
 * during mobile IME typing.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createRef, useCallback } from 'react'
import { createRoot } from 'react-dom/client'
import type { SessionView } from '@localix-code/contracts'
import { itemId, sessionId } from '@localix-code/contracts'

import { ComposerField, sizerText } from '../src/composer/composer-field.tsx'
import type { useComposer as Composer } from '../src/composer/use-composer.ts'
import { useCaret } from '../src/composer/use-composer.ts'
import { type DockProps, sameDock } from '../src/dock/dock.tsx'

const page = new Window()

beforeAll(() => {
  Object.assign(globalThis, {
    window: page,
    document: page.document,
    HTMLElement: page.HTMLElement,
    HTMLTextAreaElement: page.HTMLTextAreaElement,
    Element: page.Element,
    Node: page.Node,
    getComputedStyle: page.getComputedStyle.bind(page),
    matchMedia: page.matchMedia.bind(page),
    IS_REACT_ACT_ENVIRONMENT: true,
  })
})

afterAll(async () => {
  await page.happyDOM.close()
})

test('sizerText reserves a space for empty text and trailing line breaks', () => {
  expect(sizerText('')).toBe(' ')
  expect(sizerText('hello')).toBe('hello')
  expect(sizerText('hello\n')).toBe('hello\n ')
  expect(sizerText('line 1\nline 2')).toBe('line 1\nline 2')
})

test('ComposerField sizes via CSS grid mirror with zero JS reflow or inline style mutations', async () => {
  const input = createRef<HTMLTextAreaElement>()
  const makeComposer = (text: string, busy: boolean) =>
    ({
      input,
      draft: { text, parts: [] },
      suggest: {
        open: null,
        active: 0,
        setActive: () => undefined,
        refresh: () => undefined,
        focus: () => undefined,
      },
      busy,
      type: () => undefined,
      attach: () => undefined,
      onKeyDown: () => undefined,
    }) as unknown as ReturnType<typeof Composer>

  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  await act(async () => {
    root.render(
      <ComposerField
        c={makeComposer('hello', false)}
        commands={[]}
        activeId={undefined}
        underWay
      />,
    )
  })

  const field = input.current
  const sizer = host.querySelector<HTMLElement>('.lx-composer-sizer')
  expect(field).not.toBeNull()
  expect(sizer?.getAttribute('aria-hidden')).toBe('true')
  expect(sizer?.textContent).toBe('hello')
  expect(field?.style.height).toBe('')

  let measurements = 0
  if (field) {
    Object.defineProperty(field, 'scrollHeight', {
      configurable: true,
      get: () => {
        measurements += 1
        return 88
      },
    })
  }

  await act(async () => {
    root.render(
      <ComposerField
        c={makeComposer('hello\nworld\n', true)}
        commands={[]}
        activeId={undefined}
        underWay
      />,
    )
  })
  expect(measurements).toBe(0)
  expect(field?.style.height).toBe('')
  expect(sizer?.textContent).toBe('hello\nworld\n ')

  await act(async () => root.unmount())
  host.remove()
})

test('ComposerField preserves active IME composition and still applies external clear/pick', async () => {
  const input = createRef<HTMLTextAreaElement>()
  const makeComposer = (text: string) =>
    ({
      input,
      draft: { text, parts: [] },
      suggest: {
        open: null,
        active: 0,
        setActive: () => undefined,
        refresh: () => undefined,
        focus: () => undefined,
      },
      busy: true,
      type: () => undefined,
      attach: () => undefined,
      onKeyDown: () => undefined,
    }) as unknown as ReturnType<typeof Composer>

  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  await act(async () => {
    root.render(<ComposerField c={makeComposer('')} commands={[]} activeId={undefined} underWay />)
  })
  const field = input.current
  expect(field).not.toBeNull()
  if (!field) return

  // Simulate Android IME composition: user types "при" while React still renders stale "п".
  await act(async () => {
    field.dispatchEvent(new page.Event('compositionstart', { bubbles: true }) as unknown as Event)
    field.value = 'при'
    root.render(<ComposerField c={makeComposer('п')} commands={[]} activeId={undefined} underWay />)
  })
  expect(field.value).toBe('при')

  // External clear (e.g. Send pressed while underlined) always resets the field cleanly.
  await act(async () => {
    root.render(<ComposerField c={makeComposer('')} commands={[]} activeId={undefined} underWay />)
  })
  expect(field.value).toBe('')

  await act(async () => root.unmount())
  host.remove()
})

test('sameDock ignores streaming session.items updates while a turn is running', () => {
  const sid = sessionId('s1')
  const iid = itemId('i1')
  expect(sid).not.toBeNull()
  expect(iid).not.toBeNull()
  if (!sid || !iid) return
  const baseSession: SessionView = {
    id: sid,
    title: 'Chat',
    cwd: '/repo',
    harness: null,
    open: 'live',
    turn: { state: 'running', since: 1, stopReason: null },
    items: [{ kind: 'text', id: iid, markdown: 'hi', streaming: true, subagent: null }],
    asks: [],
    options: [],
    commands: [],
    plan: [],
    usage: null,
    history: 'complete',
    queue: [],
    queueHeld: false,
    suggestions: [],
    subagents: [],
    background: [],
  }
  const baseProps = {
    session: baseSession,
    settings: { enterSends: true } as DockProps['settings'],
    harnesses: [],
    limits: [],
    signedIn: {},
    workspace: {} as DockProps['workspace'],
  } as DockProps

  // Streaming chunk mutates `session.items`: Dock skips redrawing while running.
  const streamed: DockProps = {
    ...baseProps,
    session: {
      ...baseSession,
      items: [{ kind: 'text', id: iid, markdown: 'hi there', streaming: true, subagent: null }],
    },
  }
  expect(sameDock(baseProps, streamed)).toBe(true)

  // Turn finishing or a new queue entry triggers a redraw.
  const ended: DockProps = {
    ...streamed,
    session: { ...streamed.session, turn: { state: 'idle', since: 2, stopReason: 'end_turn' } },
  }
  expect(sameDock(streamed, ended)).toBe(false)
})

test("typing never rewrites the field's own text node: React holds no value of its own for it", async () => {
  const input = createRef<HTMLTextAreaElement>()
  const makeComposer = (text: string) =>
    ({
      input,
      draft: { text, parts: [] },
      suggest: {
        open: null,
        active: 0,
        setActive: () => undefined,
        refresh: () => undefined,
        focus: () => undefined,
      },
      busy: false,
      type: () => undefined,
      attach: () => undefined,
      onKeyDown: () => undefined,
    }) as unknown as ReturnType<typeof Composer>
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const render = (text: string) =>
    act(async () => {
      root.render(
        <ComposerField c={makeComposer(text)} commands={[]} activeId={undefined} underWay />,
      )
    })
  await render('h')
  const field = input.current
  // Every key changes the draft; the textarea's default (its text child) must stay as it began.
  for (const text of ['he', 'hel', 'hell', 'hello']) {
    if (field) field.value = text
    await render(text)
  }
  expect(field?.defaultValue).toBe('h')
  expect(field?.value).toBe('hello')
  await act(async () => root.unmount())
  host.remove()
})

test('a field opened on a kept draft has its caret after the last word', async () => {
  const input = createRef<HTMLTextAreaElement>()
  function Field(props: { readonly text: string }) {
    useCaret(input, { text: props.text, parts: [] })
    // A browser opens a field with its caret before the first word.
    const opened = (field: HTMLTextAreaElement | null) => {
      if (field && input.current !== field) field.setSelectionRange(0, 0)
      input.current = field
    }
    return <textarea ref={useCallback(opened, [])} value={props.text} readOnly />
  }
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  await act(async () => root.render(<Field text="Fix the cart" />))
  expect(input.current?.selectionStart).toBe(12)
  // What is typed or moved after that is the person's: a new drawing leaves the caret alone.
  input.current?.setSelectionRange(3, 3)
  await act(async () => root.render(<Field text="Fix the cart" />))
  expect(input.current?.selectionStart).toBe(3)
  await act(async () => root.unmount())
  host.remove()
})
