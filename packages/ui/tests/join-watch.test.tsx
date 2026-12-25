/**
 * Add Another Computer, heard through the machine in use: the line to run first; the new computer
 * asking with its code is answered right in the flow (the screen's own ask held meanwhile); once the
 * account lists it the machines are read again, once; online in them the flow ends naming it, and
 * Open opens it in the window.
 */
import type { Intent, LocalixAccountView } from '@localix-code/contracts'
import { NO_ACCOUNT } from '@localix-code/contracts'
import { afterAll, expect, test } from 'bun:test'
import { MotionGlobalConfig } from 'motion/react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { HostProvider, type UiHost } from '../src/host.tsx'
import { JoinAsks } from '../src/home/account-section.tsx'
import { AddMachine } from '../src/machines/add-machine.tsx'
import type { MachineEntry } from '../src/machines/machine-list.ts'
import { openPage } from './support/page.ts'

const page = openPage()
Object.assign(globalThis, {
  getComputedStyle: page.getComputedStyle.bind(page),
  requestAnimationFrame: page.requestAnimationFrame.bind(page),
  cancelAnimationFrame: page.cancelAnimationFrame.bind(page),
})
MotionGlobalConfig.skipAnimations = true
afterAll(() => page.happyDOM.close())

const HERE = { id: 'a'.repeat(32), name: 'This Mac', platform: 'macos', here: true }
const MAC = { id: 'c'.repeat(32), name: 'Studio', platform: 'macos', here: false }
const ACCOUNT: LocalixAccountView = {
  ...NO_ACCOUNT,
  state: 'signedIn',
  standing: 'member',
  devices: [HERE],
}

async function render(first = ACCOUNT) {
  page.document.body.innerHTML = ''
  const host = page.document.createElement('div')
  page.document.body.append(host)
  const root = createRoot(host as unknown as HTMLElement)
  const posted: Intent[] = []
  const picked: string[] = []
  let reads = 0
  const ui = { post: (intent: Intent) => posted.push(intent) } as unknown as UiHost
  const draw = (account: LocalixAccountView, list: readonly MachineEntry[]) =>
    act(async () =>
      root.render(
        <HostProvider value={ui}>
          <JoinAsks account={account} machine="this computer" />
          <AddMachine
            open
            close={() => undefined}
            heard={{ account, post: ui.post }}
            enrollKey={() => Promise.resolve('lxe_key')}
            machines={{
              list,
              current: HERE.id,
              pick: (id) => picked.push(id),
              refresh: () => {
                reads += 1
                return Promise.resolve()
              },
            }}
          />
        </HostProvider>,
      ),
    )
  await draw(first, [])
  return { root, draw, posted, picked, reads: () => reads }
}

const text = () => page.document.body.textContent ?? ''
/** What a found element is to these helpers: its words, and its label's. */
interface Worded {
  readonly textContent: string | null
  querySelector(selector: string): { readonly textContent: string | null } | null
}
const named = (each: Worded) =>
  (each.querySelector('.lx-button-label')?.textContent ?? each.textContent ?? '').trim()
const button = (words: string) =>
  [...page.document.querySelectorAll('button')].find((each) => named(each) === words) as
    | HTMLButtonElement
    | undefined

test('the line first, then the computer let in by its code, the screen’s own ask held', async () => {
  const flow = await render()
  expect(text()).toContain('lxe_key')
  expect(text()).toContain('Waiting for the other computer')
  const asks = { rid: 'r1', name: MAC.name, platform: 'macos', ready: true }
  await flow.draw({ ...ACCOUNT, requests: [asks] }, [])
  expect(text()).toContain(`Type the code ${MAC.name} shows.`)
  // One thing asks at a time: the flow, not the screen's dialog.
  expect(text()).not.toContain(`Allow ${MAC.name}?`)
  // The code's cells take the keys; typing them is the browser's to prove (`apps/catalog`).
  expect(page.document.querySelector('.lx-flow-act .lx-code-cells')).not.toBeNull()
  expect(button('Let In')?.disabled).toBe(true)
  await act(async () => button('Deny')?.click())
  expect(flow.posted).toContainEqual({ type: 'device.deny', rid: 'r1' })
  await act(async () => flow.root.unmount())
})

test('joined, the machines read once; online, it ends naming it and Open opens it', async () => {
  const flow = await render()
  const joined = { ...ACCOUNT, devices: [HERE, MAC] }
  await flow.draw(joined, [])
  expect(flow.reads()).toBe(1)
  expect(text()).toContain('Joined, coming online')
  await flow.draw(joined, [])
  expect(flow.reads()).toBe(1)
  const entry = { id: MAC.id, name: MAC.name, detail: '', way: 'relay' as const, version: '0.9.0' }
  await flow.draw(joined, [entry])
  expect(page.document.querySelector('.lx-seal')).not.toBeNull()
  expect(text()).toContain('Studio joined')
  expect(text()).toContain('macOS · localixd 0.9.0')
  await act(async () => button('Open Studio')?.click())
  expect(flow.picked).toEqual([MAC.id])
  await act(async () => flow.root.unmount())
})

test('the flow stands with no host around it: its answers go by what it is given', async () => {
  // Over the window the flow is outside the workspace's scope (the Web's window places it
  // there), so nothing in it may ask a host of the tree: it once threw and left the page blank.
  page.document.body.innerHTML = ''
  const host = page.document.createElement('div')
  page.document.body.append(host)
  const posted: Intent[] = []
  const alone = createRoot(host as unknown as HTMLElement)
  await act(async () =>
    alone.render(
      <AddMachine
        open
        close={() => undefined}
        heard={{ account: ACCOUNT, post: (intent) => posted.push(intent) }}
        enrollKey={() => Promise.resolve('lxe_key')}
        machines={{
          list: [{ id: HERE.id, name: HERE.name, detail: '', way: 'this' }],
          current: HERE.id,
          pick: () => undefined,
        }}
      />,
    ),
  )
  expect(page.document.body.textContent).toContain('Add Another Computer')
  await act(async () => alone.unmount())
})

test('signed out, the line is out of reach and Sign In stands under it; signed in, it goes on', async () => {
  // A copy: `NO_ACCOUNT` itself is an account localixd has said nothing of yet.
  const flow = await render({ ...NO_ACCOUNT })
  expect(text()).toContain('Sign in to your Localix Account to add another computer.')
  // Nothing can join an account nobody is signed in to: the flow waits for nothing yet.
  expect(text()).not.toContain('Waiting for the other computer')
  expect(text()).not.toContain('lxe_key')
  expect(page.document.querySelector('fieldset[disabled] .lx-command')).not.toBeNull()
  await act(async () => button('Sign In…')?.click())
  expect(flow.posted).toContainEqual({ type: 'account.signin', how: 'browser' })
  await flow.draw({ ...NO_ACCOUNT, state: 'signingIn' }, [])
  expect(text()).toContain('Signing in…')
  expect(button('Sign In…')).toBeUndefined()
  // The devices the account had already are none of them the new computer.
  await flow.draw({ ...ACCOUNT, devices: [HERE, MAC] }, [])
  expect(text()).toContain('Waiting for the other computer')
  expect(text()).toContain('lxe_key')
  await act(async () => flow.root.unmount())
})

test('an account not read yet is not signed out: the plain line, then the key once it is read', async () => {
  const flow = await render(NO_ACCOUNT)
  expect(text()).not.toContain('Sign in to your Localix Account')
  expect(button('Sign In…')).toBeUndefined()
  expect(page.document.querySelector('fieldset[disabled]')).toBeNull()
  expect(page.document.querySelector('.lx-command')).not.toBeNull()
  // Whether anything can join is not known yet either.
  expect(text()).not.toContain('Waiting for the other computer')
  await flow.draw(ACCOUNT, [])
  expect(text()).toContain('lxe_key')
  expect(text()).toContain('Waiting for the other computer')
  await act(async () => flow.root.unmount())
})
