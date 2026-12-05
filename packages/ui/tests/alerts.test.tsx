/**
 * The one line over the composer: an agent that is not signed in is offered its sign-in from its
 * state, before anything is sent, and the offer goes once it says it is signed in; a live failure
 * says its reason with Retry; the sign-in comes first; words longer than the line stay on one line
 * that scrolls sideways.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { HarnessId, HarnessView, Intent, Item, SignInState } from '@localix-code/contracts'
import { harnessId, sessionId } from '@localix-code/contracts'

import { AlertLine } from '../src/dock/alert-line.tsx'
import type { AlertInputs } from '../src/dock/alerts.ts'
import { useAlert } from '../src/dock/alerts.ts'
import { HostProvider } from '../src/host.tsx'
import type { UiHost } from '../src/host.tsx'
import { SlotsProvider } from '../src/slots.tsx'

const page = new Window()

beforeAll(() => {
  Object.assign(globalThis, {
    window: page,
    document: page.document,
    HTMLElement: page.HTMLElement,
    SVGElement: page.SVGElement,
    Element: page.Element,
    Node: page.Node,
    getComputedStyle: page.getComputedStyle.bind(page),
    requestAnimationFrame: page.requestAnimationFrame.bind(page),
    cancelAnimationFrame: page.cancelAnimationFrame.bind(page),
    IS_REACT_ACT_ENVIRONMENT: true,
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
    MutationObserver: page.MutationObserver,
  })
})
afterAll(async () => {
  await page.happyDOM.close()
})

const CLAUDE = harnessId('claude-acp') as HarnessId
const SID =
  sessionId('s1') ??
  (() => {
    throw new Error('s1')
  })()

const harness: HarnessView = {
  id: CLAUDE,
  name: 'Claude Code',
  state: 'ready',
  icon: null,
  source: 'installed',
  removable: false,
  signIn: [],
}

/** A host that keeps what the page posts; every other member does nothing. */
function recording(posted: Intent[]): UiHost {
  const idle = (): unknown =>
    new Proxy(() => undefined, { get: () => idle(), apply: () => undefined })
  return new Proxy(idle() as object, {
    get: (_target, key) => (key === 'post' ? (intent: Intent) => posted.push(intent) : idle()),
  }) as UiHost
}

const failed = (text: string): Item => ({
  kind: 'notice',
  id: 'n1' as Item['id'],
  level: 'error',
  text,
  subagent: null,
  retry: [{ kind: 'text', text: 'Hi' }],
})

function inputs(over: { signedIn?: SignInState; items?: readonly Item[] }): AlertInputs {
  return {
    harness: { id: CLAUDE, name: 'Claude Code' },
    harnesses: [harness],
    signedIn: over.signedIn ? { [CLAUDE]: over.signedIn } : {},
    chat: { id: SID, items: over.items ?? [] },
    idle: true,
    limits: [],
    page: null,
  }
}

function Probe({ of }: { readonly of: AlertInputs }) {
  const alert = useAlert(of)
  return alert ? <AlertLine alert={alert} /> : null
}

interface Shown {
  readonly root: Element
  readonly posted: Intent[]
  readonly show: (of: AlertInputs) => Promise<void>
}

async function shown(signIn: (() => void) | null): Promise<Shown> {
  const root = page.document.createElement('div') as unknown as Element
  page.document.body.append(root as never)
  const posted: Intent[] = []
  const react = createRoot(root)
  const show = async (of: AlertInputs) => {
    await act(async () => {
      react.render(
        <HostProvider value={recording(posted)}>
          <SlotsProvider value={{ signIn: () => signIn }}>
            <Probe of={of} />
          </SlotsProvider>
        </HostProvider>,
      )
    })
  }
  return { root, posted, show }
}

const words = (root: Element) => root.querySelector('.lx-alert-words')?.textContent ?? ''
const buttons = (root: Element) =>
  [...root.querySelectorAll('button')].map((button) => button.textContent)

async function click(root: Element, label: string): Promise<void> {
  const button = [...root.querySelectorAll('button')].find((each) => each.textContent === label)
  await act(async () => {
    ;(button as unknown as HTMLButtonElement).click()
  })
}

test('an agent not signed in is offered its sign-in, which runs the host’s own', async () => {
  let opened = 0
  const { root, show } = await shown(() => (opened += 1))
  await show(inputs({ signedIn: 'unauthenticated' }))
  expect(root.querySelector('.lx-alert')?.getAttribute('data-level')).toBe('offer')
  expect(words(root)).toBe('Claude Code is not signed in')
  expect(buttons(root)).toEqual(['Sign In'])
  await click(root, 'Sign In')
  expect(opened).toBe(1)
})

test('the offer goes once the agent says it is signed in', async () => {
  const { root, show } = await shown(() => undefined)
  await show(inputs({ signedIn: 'unauthenticated' }))
  expect(root.querySelector('.lx-alert')).not.toBeNull()
  await show(inputs({ signedIn: 'authenticated' }))
  expect(root.querySelector('.lx-alert')).toBeNull()
  await show(inputs({ signedIn: 'unknown' }))
  expect(root.querySelector('.lx-alert')).toBeNull()
})

test('with nowhere to sign in from here, it says where, and offers no button', async () => {
  const { root, show } = await shown(null)
  await show(inputs({ signedIn: 'unauthenticated' }))
  expect(words(root)).toContain('sign in where it runs')
  expect(buttons(root)).toEqual([])
})

test('a live failure says its reason, and Retry sends the message again', async () => {
  const { root, posted, show } = await shown(null)
  await show(inputs({ items: [failed('The agent stopped')] }))
  expect(root.querySelector('.lx-alert')?.getAttribute('role')).toBe('alert')
  expect(words(root)).toBe('The agent stopped')
  await click(root, 'Retry')
  expect(posted).toHaveLength(1)
  expect(posted[0]).toMatchObject({ type: 'prompt.retry', session: SID })
})

test('the sign-in comes before a failure', async () => {
  const { root, show } = await shown(() => undefined)
  await show(inputs({ signedIn: 'unauthenticated', items: [failed('The agent stopped')] }))
  expect(words(root)).toBe('Claude Code is not signed in')
})

test('words longer than the line stay whole, on one line that scrolls', async () => {
  const long = 'x'.repeat(400)
  const { root, show } = await shown(null)
  await show(inputs({ items: [failed(long)] }))
  const line = root.querySelector('.lx-alert-words')
  expect(line?.textContent).toBe(long)
  expect(line?.children.length).toBe(1)
})
