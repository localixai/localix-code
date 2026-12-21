/**
 * Add Computer (`servers/add-server.tsx`, TERM-162): opened on a place a person chose in the window
 * (`at`), the drawer shows that place's page at once, never the choice again. On the person's
 * computer it offers what Add Your Computer does (Download for Mac, Without the App), which needs
 * nothing of this device's account; signed out here, one line under them says to sign in here
 * too, with the account's Sign In….
 */
import { afterAll, expect, test } from 'bun:test'
import { MotionGlobalConfig } from 'motion/react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { PhoneServers } from '@localix-code/contracts'

import { AddServer } from '../src/servers/add-server.tsx'
import type { AgentMarks } from '../src/servers/server-new.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
MotionGlobalConfig.skipAnimations = true
afterAll(() => page.happyDOM.close())

const SERVERS = {} as PhoneServers
const MARKS = {} as AgentMarks

async function draw(account: 'in' | 'out', signIn: () => void) {
  const node = document.createElement('div')
  document.body.append(node)
  const root = createRoot(node)
  await act(async () =>
    root.render(
      <AddServer
        open
        at="computer"
        close={() => undefined}
        servers={SERVERS}
        marks={MARKS}
        create={() => Promise.resolve()}
        account={{ need: account, signIn }}
      />,
    ),
  )
  return async () => {
    await act(async () => root.unmount())
    node.remove()
  }
}

/** Under a disabled fieldset, which a browser keeps from every press, key and focus. */
const outOfReach = (control: Element | null): boolean =>
  (control?.closest('fieldset') as { readonly disabled: boolean } | null)?.disabled === true

const linkNamed = (words: string) =>
  [...document.querySelectorAll('a')].find((each) => each.textContent?.trim() === words)

test('opened on the computer, signed out: the ways in reach, and Sign In… under them', async () => {
  let signedIn = 0
  const done = await draw('out', () => (signedIn += 1))
  const sheet = document.querySelector('[aria-label="On your computer"]')
  expect(sheet).not.toBeNull()
  const text = document.body.textContent ?? ''
  expect(text).not.toContain('On this phone')
  expect(linkNamed('Download for Mac')?.getAttribute('href')).toBe('https://localix.ai/code/')
  expect(outOfReach(linkNamed('Download for Mac') ?? null)).toBe(false)
  expect(document.querySelector('details summary')?.textContent).toBe('Without the App')
  expect(text).toContain('Then sign in here with the same account to see it.')
  const signIn = [...document.querySelectorAll('button')].find(
    (each) => each.textContent?.trim() === 'Sign In…',
  )
  await act(async () => signIn?.click())
  expect(signedIn).toBe(1)
  await done()
})

test('opened on the computer, signed in: the ways, and nothing of signing in', async () => {
  const done = await draw('in', () => undefined)
  expect(linkNamed('Download for Mac')).toBeDefined()
  expect(document.body.textContent).not.toContain('Sign In…')
  await done()
})
