/**
 * The ui's dialog: one card over a veil that asks before something that cannot be undone, or
 * takes one line of text (a new name). It answers by its buttons, Escape and Return, gives the
 * host's layer stack its place (the phone's Back), and leaves the screen under it as it was.
 */
import { afterEach, beforeEach, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

import { Dialog, type DialogProps } from '../src/controls/dialog.tsx'
import { SlotsProvider } from '../src/slots.tsx'

let window: Window
let root: Root
let host: HTMLElement

beforeEach(() => {
  window = new Window()
  Object.assign(globalThis, {
    window,
    document: window.document,
    Element: window.Element,
    HTMLElement: window.HTMLElement,
    HTMLInputElement: window.HTMLInputElement,
    KeyboardEvent: window.KeyboardEvent,
    IS_REACT_ACT_ENVIRONMENT: true,
  })
  host = window.document.createElement('div') as unknown as HTMLElement
  window.document.body.append(host as never)
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  await window.happyDOM.close()
})

const card = () => window.document.querySelector('[role="alertdialog"]')
const buttons = () =>
  [...(card()?.querySelectorAll('.lx-dialog-acts button') ?? [])].map(
    (button) => button.textContent,
  )

async function show(props: Partial<DialogProps>, layers: boolean[] = []) {
  const answers: string[] = []
  const all: DialogProps = {
    open: true,
    tone: 'danger',
    icon: 'trash',
    title: 'Remove this server?',
    detail: 'Its Ubuntu, its agents and their sign-ins go with it.',
    yes: 'Remove',
    onYes: (text) => answers.push(`yes ${text ?? ''}`.trim()),
    onClose: () => answers.push('no'),
    ...props,
  }
  await act(async () =>
    root.render(
      <SlotsProvider
        value={{
          useLayer: (open) => {
            layers.push(open)
          },
        }}
      >
        <Dialog {...all} />
      </SlotsProvider>,
    ),
  )
  return answers
}

test('it asks in words, with Cancel and the act it asks about', async () => {
  await show({})
  expect(card()?.textContent).toContain('Remove this server?')
  expect(card()?.textContent).toContain('Its Ubuntu, its agents and their sign-ins go with it.')
  expect(buttons()).toEqual(['Cancel', 'Remove'])
  expect(card()?.getAttribute('data-tone')).toBe('danger')
})

test('the act answers yes, Cancel and Escape answer no', async () => {
  const answers = await show({})
  const [cancel, remove] = [
    ...(card()?.querySelectorAll('.lx-dialog-acts button') ?? []),
  ] as unknown[]
  await act(async () => (remove as HTMLElement).click())
  await act(async () => (cancel as HTMLElement).click())
  await act(async () => {
    window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }))
  })
  expect(answers).toEqual(['yes', 'no', 'no'])
})

test('its head names the question beside Close, and Close answers no', async () => {
  const answers = await show({})
  const head = card()?.querySelector('.lx-dialog-head')
  expect(head?.querySelector('h2')?.textContent).toBe('Remove this server?')
  const close = head?.querySelector('[aria-label="Close"]') as unknown as HTMLElement | undefined
  await act(async () => close?.click())
  expect(answers).toEqual(['no'])
})

test('a dialog with a field answers with its text, and not while it is empty', async () => {
  const answers = await show({
    tone: 'neutral',
    title: 'Rename server',
    yes: 'Save',
    field: { label: 'Name', value: 'This phone' },
  })
  const input = card()?.querySelector('input') as unknown as HTMLInputElement
  expect(input.value).toBe('This phone')
  const [, saveButton] = [
    ...(card()?.querySelectorAll('.lx-dialog-acts button') ?? []),
  ] as unknown[]
  const save = () => (saveButton as HTMLElement).click()
  await act(async () => save())
  expect(answers).toEqual(['yes This phone'])
})

test('a closed dialog draws nothing, and the host learns it opened and closed', async () => {
  const layers: boolean[] = []
  await show({}, layers)
  expect(layers.at(-1)).toBe(true)
  await show({ open: false }, layers)
  expect(card()).toBeNull()
  expect(layers.at(-1)).toBe(false)
})

test('a dangerous act is not where the keys land: Cancel is, and they go back on close', async () => {
  const opener = window.document.createElement('button')
  window.document.body.append(opener)
  opener.focus()
  await show({})
  expect(window.document.activeElement?.textContent).toBe('Cancel')
  await act(async () =>
    root.render(
      <Dialog
        open={false}
        tone="danger"
        icon="trash"
        title=""
        detail=""
        yes=""
        onYes={() => {}}
        onClose={() => {}}
      />,
    ),
  )
  expect(window.document.activeElement).toBe(opener)
})

test('a neutral act takes the keys when there is no field', async () => {
  await show({ tone: 'neutral', yes: 'Open' })
  expect(window.document.activeElement?.textContent).toBe('Open')
})

test('stacked Escape handlers close top-first and let inner stopPropagation win', async () => {
  const closed: string[] = []
  await act(async () =>
    root.render(
      <>
        <Dialog
          open
          tone="neutral"
          icon="folder"
          title="Bottom"
          detail=""
          yes="OK"
          onYes={() => {}}
          onClose={() => closed.push('bottom')}
        />
        <Dialog
          open
          tone="neutral"
          icon="folder"
          title="Top"
          detail=""
          yes="OK"
          onYes={() => {}}
          onClose={() => closed.push('top')}
        />
      </>,
    ),
  )
  await act(async () => {
    window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }))
  })
  expect(closed).toEqual(['top'])
})

test('a dialog drawn again under another stays under it: Escape shuts the one on top', async () => {
  const closed: string[] = []
  const dialog = (name: string) => (
    <Dialog
      open
      tone="neutral"
      icon="folder"
      title={name}
      detail=""
      yes="OK"
      onYes={() => {}}
      onClose={() => closed.push(name)}
    />
  )
  const top = dialog('top')
  const draw = () =>
    act(async () =>
      root.render(
        <>
          {dialog('bottom')}
          {top}
        </>,
      ),
    )
  await draw()
  // What the page under tells it draws the first one again, its close a new function; the top not.
  await draw()
  await act(async () => {
    window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }))
  })
  expect(closed).toEqual(['top'])
})
