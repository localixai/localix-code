/**
 * An agent's sign-in program as a person meets it. A program that asks to open a page is a step:
 * where to continue, the code to type there, a button that opens the page, and the program's
 * terminal one press away in a sheet; a page that comes back to the machine's loopback says so where
 * the machine is reached from afar. One that names no page is answered in that terminal. Once it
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
const link = () => page.document.querySelector('a.lx-button, a.lx-signin-way')
const sheet = () => page.document.querySelector('.lx-signin-sheet')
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
  expect(link()?.hasAttribute('data-lx-asked')).toBe(true)
  expect(link()?.className).toContain('lx-button-ink')
  // Pressed once, it opens the page again, the quieter for it.
  page.document.addEventListener('click', (event) => event.preventDefault(), { once: true })
  await act(async () => (link() as unknown as HTMLElement | null)?.click())
  expect(text()).toContain('Finish on github.com. This goes on by itself.')
  expect(link()?.textContent).toBe('Open the Page Again')
  expect(link()?.className).toBe('lx-signin-way')
  // Nothing invites keys the program does not read: its screen is one step away.
  expect(sheet()).toBeNull()
  expect(text()).toContain('Show the Terminal')
  await shown.end()
})

test('a program that opened the browser on this computer leaves nothing to press first', async () => {
  const lines = ['Opening browser to sign in…', AUTHORIZE, 'Paste code here if prompted >']
  const here = await draw(program(lines, RUNNING), HERE)
  expect(text()).toContain('Finish on github.com. This goes on by itself.')
  expect(page.document.querySelector('.lx-button-ink')).toBeNull()
  // The code is for the rare page that gives one: its field comes as it is asked for.
  expect(page.document.querySelector('input')).toBeNull()
  await act(async () => button('Enter a Code')?.click())
  expect(page.document.querySelector('input')?.getAttribute('placeholder')).toBe(
    'Paste authorization code',
  )
  await here.end()
  // From afar its browser is not the person's: the page is opened here, and the code brought back.
  const far = await draw(program(lines, RUNNING))
  expect(link()?.textContent).toBe('Open Sign-In Page')
  expect(page.document.querySelector('input')).not.toBeNull()
  await far.end()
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
  const field = page.document.querySelector('input')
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

test('a program that names no page is answered in its terminal, a press away', async () => {
  const shown = await draw(program(['Provider', '> OpenAI', '  Anthropic'], RUNNING))
  expect(text()).toContain('asks the rest in its terminal')
  expect(link()).toBeNull()
  expect(sheet()).toBeNull()
  await act(async () => button('Open the Terminal')?.click())
  expect(sheet()?.textContent).toContain('> OpenAI')
  await shown.end()
})

test('what is typed in that terminal goes to the program, and it is drawn to the sheet', async () => {
  const shown = await draw(program(['Provider', '> OpenAI'], RUNNING))
  await act(async () => button('Open the Terminal')?.click())
  const field = sheet()?.querySelector('textarea')
  const down = new page.KeyboardEvent('keydown', {
    key: 'ArrowDown',
    code: 'ArrowDown',
    bubbles: true,
  })
  await act(async () => void field?.dispatchEvent(down))
  const keys = shown.posted.flatMap((each) => (each.type === 'agent.signin.keys' ? each.keys : []))
  expect(keys).toContainEqual(expect.objectContaining({ type: 'key', code: 'ArrowDown' }))
  // Nothing of it is asked of the person's own terminals.
  expect(shown.posted.filter((each) => each.type.startsWith('term.'))).toEqual([])
  await shown.end()
})

test('a key is asked for in a field of its own, with the terminal beside it', async () => {
  const shown = await draw(program(['Paste your API key:'], RUNNING))
  expect(text()).toContain('asks for a key.')
  expect(page.document.querySelector('input')?.getAttribute('type')).toBe('password')
  expect(button('Show the Terminal')).toBeDefined()
  await shown.end()
})

test('before the program said anything, the sign-in is starting, not asking', async () => {
  for (const lines of [[], ['Opening browser to sign in…']]) {
    const shown = await draw(program(lines, RUNNING))
    expect(text()).toContain('Starting the sign-in…')
    expect(button('Open the Terminal')).toBeUndefined()
    await shown.end()
  }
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
  // The sentence, then the program's own words folded, then what to press.
  const [said, details, acts] = page.document.querySelector('.lx-agents-ask')?.children ?? []
  expect(said?.textContent).toBe('The program finished, but the agent still says it is signed out.')
  expect(said?.getAttribute('role')).toBe('status')
  expect(details?.classList.contains('lx-signin-details')).toBe(true)
  expect(acts?.textContent).toBe('Try AgainDone')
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
