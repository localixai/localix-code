/**
 * Words that come back to a chat by themselves, their message taken out of the queue to edit or not
 * sent: they go into that chat's field with why, wherever the person is by then. What the person
 * types into elsewhere keeps the keyboard, and the line that says why is over that chat's field
 * alone, until it is sent again or hidden.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { act, useRef } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { useDraft } from '../src/composer/use-draft.ts'
import { AlertLine } from '../src/dock/alert-line.tsx'
import { useSaidAlert } from '../src/dock/said-alert.ts'
import { HostProvider } from '../src/host.tsx'
import { createPageStore } from '../src/page/store.ts'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(async () => page.happyDOM.close())

let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ''
})

/** A chat's field with the line over it, as the dock has them. */
function Chat({ id }: { readonly id: string }) {
  const input = useRef<HTMLTextAreaElement>(null)
  const { draft, clear } = useDraft(id, input)
  const alert = useSaidAlert(id)
  return (
    <>
      {alert ? <AlertLine alert={alert} /> : null}
      <textarea id="chat" ref={input} readOnly value={draft.text} />
      <button type="button" id="send" onClick={clear} />
    </>
  )
}

const at = (id: string) => document.querySelector<HTMLElement>(`#${id}`)
const field = () => document.querySelector<HTMLTextAreaElement>('#chat')?.value

async function screen() {
  const store = createPageStore({ post: () => undefined, saved: null, save: () => undefined })
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  const show = (id: string | null) =>
    act(async () =>
      root?.render(
        <HostProvider value={store.host}>
          {id === null ? null : <Chat key={id} id={id} />}
          <input id="other" />
          <button type="button" id="edit" />
        </HostProvider>,
      ),
    )
  const back = (into: string, text: string, said: string | null) =>
    act(async () =>
      store.receive({ type: 'insert', parts: [{ kind: 'text', text }], into, back: { said } }),
    )
  return { node, show, back }
}

test('what the person types into elsewhere keeps the keyboard', async () => {
  const { show, back } = await screen()
  await show('a')
  at('other')?.focus()
  await back('a', 'say one', null)
  expect(document.activeElement?.id).toBe('other')
  expect(field()).toBe('say one')
  // The button pressed for it, or nothing, gives the caret to the words.
  at('edit')?.focus()
  await back('a', 'say two', null)
  expect(document.activeElement?.id).toBe('chat')
})

test('why it did not go is said in its own chat, until it is sent again', async () => {
  const { node, show, back } = await screen()
  await show('b')
  await back('a', 'say one', 'The message was not sent: the store did not keep it')
  expect(node.textContent).not.toContain('not sent')
  expect(field()).toBe('')
  // Nor is it lost with no chat on the screen.
  await show(null)
  await back('c', 'say two', 'The message was not sent: no')
  await show('a')
  expect(node.textContent).toContain('the store did not keep it')
  expect(field()).toBe('say one')
  await act(async () => at('send')?.click())
  expect(node.textContent).not.toContain('not sent')
  await show('c')
  expect(node.textContent).toContain('The message was not sent: no')
  await act(async () => node.querySelector<HTMLButtonElement>('[aria-label="Hide"]')?.click())
  expect(node.textContent).not.toContain('not sent')
  expect(field()).toBe('say two')
})
