/**
 * An agent's sign-in program as a person meets it. A program that asks to open a page is a step:
 * where to continue, the code to type there, a button that opens the page, and the program's own
 * screen one step away; a page that comes back to the machine's loopback says so where the
 * machine is reached from afar. A program that names no page is answered on its screen. Once it
 * ends, an agent that cannot say how it stands, or still says it is signed out, is told plainly.
 */
import type { Intent, SignInRunState, SignInTerminal, TerminalRow } from '@localix-code/contracts'
import { harnessId } from '@localix-code/contracts'
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { SignInRunning } from '../src/home/sign-in-run.tsx'
import { HostProvider, type UiHost } from '../src/host.tsx'
import type { MachineEntry } from '../src/machines/machine-list.ts'
import { SlotsProvider } from '../src/slots.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
Object.assign(globalThis, {
  getComputedStyle: page.getComputedStyle.bind(page),
  requestAnimationFrame: page.requestAnimationFrame.bind(page),
  cancelAnimationFrame: page.cancelAnimationFrame.bind(page),
})
afterAll(() => page.happyDOM.close())

const COPILOT = harnessId('copilot')
if (!COPILOT) throw new Error('no harness id')

const COLS = 60
const AUTHORIZE =
  'https://github.com/login/oauth/authorize?client_id=Ov23&redirect_uri=http%3A%2F%2F127.0.0.1%3A61062%2Fcallback&state=r1fS'

const row = (text: string): TerminalRow =>
  text === '' ? [] : [{ x: 0, text, look: null, wide: false }]

/** The program's terminal showing `lines`, each wrapped over the screen's width as a terminal
 *  wraps it. */
function program(lines: readonly string[], state: SignInRunState): SignInTerminal {
  const rows: { readonly text: string; readonly wrapped: boolean }[] = []
  for (const line of lines) {
    const parts = line.match(new RegExp(`.{1,${COLS}}`, 'gu')) ?? ['']
    parts.forEach((text, at) => rows.push({ text, wrapped: at < parts.length - 1 }))
  }
  return {
    id: COPILOT as NonNullable<typeof COPILOT>,
    method: 'login',
    state,
    screen: {
      cols: COLS,
      rows: rows.length,
      lines: rows.map((each) => row(each.text)),
      wrapped: rows.map((each) => each.wrapped),
      cursor: null,
      colors: null,
      alternate: false,
      found: null,
    },
  }
}

const RUNNING: SignInRunState = { at: 'running', terminal: 't-1' }
const ended = (agent: 'asked' | 'said' | 'silent'): SignInRunState => ({
  at: 'ended',
  terminal: 't-1',
  end: { code: 0, signal: null },
  agent,
})

const FAR: MachineEntry = { id: 'm1', name: 'okak’s MacBook Pro', detail: '', way: 'relay' }
const HERE: MachineEntry = { id: 'm1', name: 'This Mac', detail: '', way: 'this' }

async function draw(run: SignInTerminal, machine: MachineEntry = FAR) {
  page.document.body.innerHTML = ''
  const node = page.document.createElement('div')
  page.document.body.append(node)
  const root = createRoot(node as unknown as HTMLElement)
  const posted: Intent[] = []
  const host = { post: (intent: Intent) => posted.push(intent) } as unknown as UiHost
  const machines = { list: [machine], current: machine.id, pick: () => undefined }
  await act(async () =>
    root.render(
      <HostProvider value={host}>
        <SlotsProvider value={{ machines }}>
          <SignInRunning run={run} />
        </SlotsProvider>
      </HostProvider>,
    ),
  )
  return { posted, end: () => act(async () => root.unmount()) }
}

const text = () => page.document.body.textContent ?? ''
const link = () => page.document.querySelector('a.lx-button')
const button = (words: string) =>
  [...page.document.querySelectorAll('button')].find((each) => each.textContent === words)

test('a program that asks to open a page is a step with a button, not a wall of address', async () => {
  const shown = await draw(
    program(
      ['Opening your browser to authenticate...', AUTHORIZE, 'Waiting for authorization...'],
      RUNNING,
    ),
  )
  expect(text()).toContain('Continue on github.com.')
  expect(link()?.textContent).toBe('Open Sign-In Page')
  // The address is the program's own, whole across the rows it wrapped over.
  expect(link()?.getAttribute('href')).toBe(AUTHORIZE)
  expect(link()?.getAttribute('target')).toBe('_blank')
  // Nothing invites keys the program does not read: its screen is one step away.
  expect(page.document.querySelector('[aria-label="Keys"]')).toBeNull()
  expect(text()).toContain('Show the Program')
  await shown.end()
})

test('a page that comes back to the machine itself says so where the machine is far', async () => {
  const lines = [AUTHORIZE, 'Waiting for authorization...']
  const far = await draw(program(lines, RUNNING))
  expect(page.document.querySelector('[role="note"]')?.textContent).toBe(
    'This way finishes on okak’s MacBook Pro itself: open the page in a browser on that computer.',
  )
  expect(page.document.querySelector('[aria-label="Copy the sign-in link"]')).not.toBeNull()
  await far.end()
  const here = await draw(program(lines, RUNNING), HERE)
  expect(page.document.querySelector('[role="note"]')).toBeNull()
  await here.end()
})

test('a page flow that asks to paste a callback URL shows the input field directly', async () => {
  const shown = await draw(program([AUTHORIZE, 'Paste the callback URL here:'], RUNNING))
  const field = page.document.querySelector('[aria-label="Type into the sign-in program"]')
  expect(field).not.toBeNull()
  expect(field?.getAttribute('placeholder')).toBe('Paste callback URL or code')
  await shown.end()
})

test('a device code stands by itself, with its copy, over the page to type it on', async () => {
  const shown = await draw(
    program(
      [
        'To authenticate, visit https://github.com/login/device and enter the code below.',
        'First copy your one-time code: 1A2B-3C4D',
        'Waiting for authorization...',
      ],
      RUNNING,
    ),
  )
  expect(text()).toContain('Enter this code on github.com.')
  expect(page.document.querySelector('.lx-command')?.textContent).toContain('1A2B-3C4D')
  expect(link()?.getAttribute('href')).toBe('https://github.com/login/device')
  expect(page.document.querySelector('[role="note"]')).toBeNull()
  await shown.end()
})

test('a program that names no page is answered on its screen, with the keys', async () => {
  const shown = await draw(program(['Provider', '> OpenAI', '  Anthropic'], RUNNING))
  expect(text()).toContain('Answer the program below')
  expect(page.document.querySelector('[aria-label="Keys"]')).not.toBeNull()
  expect(link()).toBeNull()
  await shown.end()
})

test('Tab on the program’s screen moves the focus on: the keyboard is never held there', async () => {
  const shown = await draw(program(['Provider', '> OpenAI'], RUNNING))
  const screen = page.document.querySelector('[aria-label="Sign-in program"]')
  const tab = new page.KeyboardEvent('keydown', { key: 'Tab', code: 'Tab', bubbles: true })
  await act(async () => void screen?.dispatchEvent(tab))
  expect(shown.posted).toEqual([])
  // The program's own Tab is the key beside its screen.
  await act(async () =>
    (page.document.querySelector('[aria-label="Tab"]') as unknown as HTMLElement | null)?.click(),
  )
  expect(shown.posted.map((intent) => intent.type)).toEqual(['agent.signin.keys'])
  await shown.end()
})

test('an agent that cannot say how it stands is not checked forever', async () => {
  const shown = await draw(program(['Signed in.'], ended('silent')))
  expect(text()).toContain('The sign-in finished. This agent can’t say who is signed in.')
  expect(text()).not.toContain('Checking')
  await act(async () => button('Done')?.click())
  expect(shown.posted).toEqual([{ type: 'agent.signin.cancel', id: COPILOT }])
  await shown.end()
})

test('an agent that still says it is signed out offers the same way again', async () => {
  const shown = await draw(program(['Done.'], ended('said')))
  expect(text()).toContain('the agent still says it is signed out')
  await act(async () => button('Try Again')?.click())
  expect(shown.posted).toEqual([{ type: 'agent.signin', id: COPILOT, method: 'login' }])
  await shown.end()
})

test('while the agent is asked, the place says it is checking and only Cancel stands', async () => {
  const shown = await draw(program(['Signed in.'], ended('asked')))
  expect(text()).toContain('Checking the sign-in')
  expect(button('Try Again')).toBeUndefined()
  expect(button('Cancel')).not.toBeUndefined()
  await shown.end()
})
