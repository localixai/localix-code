/**
 * What the shell of a phone refuses a person about its server is said, and what they typed stays:
 * a key not kept is in its field with why under it, and goes from it once it is kept; a new name
 * and a removal refused are said as the page's toast.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { MotionGlobalConfig } from 'motion/react'
import type { ReactNode } from 'react'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import type { PhoneServer, PhoneServers } from '@localix-code/contracts'

import { RemoveServer } from '../src/servers/server-asks.tsx'
import { ServerKeysPage } from '../src/servers/server-keys.tsx'
import { ServerActs } from '../src/servers/server-own.tsx'
import type { AgentNames } from '../src/servers/server-versions.tsx'
import { dismissToast, toastNow } from '../src/toast/store.ts'
import { openPage, typeInto } from './support/page.ts'

const page = openPage()
MotionGlobalConfig.skipAnimations = true
Object.assign(globalThis, {
  requestAnimationFrame: (run: () => void) => setTimeout(run, 0),
  cancelAnimationFrame: (id: number) => clearTimeout(id),
})
afterAll(() => page.close())

let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ''
  const left = toastNow()
  if (left !== null) dismissToast(left.id)
})

async function draw(what: ReactNode) {
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  await act(async () => root?.render(what))
  return node
}

const button = (words: string) =>
  [...document.querySelectorAll('button')].find((each) => each.textContent?.trim() === words)

const press = (words: string) => act(async () => button(words)?.click())

const FULL = 'No room left on the phone.'
/** As the shell refuses: its command's words, not an `Error`. */
// oxlint-disable-next-line typescript/prefer-promise-reject-errors
const refuse = () => Promise.reject(FULL)

test('a key the server refused stays in its field with why, and goes once it is kept', async () => {
  let full = true
  const given: string[] = []
  const servers = {
    catalog: async () => ({
      base: 0,
      ready: true,
      agents: [],
      keys: [
        { name: 'ONE_KEY', label: 'First Key' },
        { name: 'TWO_KEY', label: 'Second Key' },
      ],
    }),
    keys: async () => [...given],
    setKey: (_id: string, name: string) =>
      full ? refuse() : Promise.resolve(void given.push(name)),
  } as unknown as PhoneServers
  const node = await draw(<ServerKeysPage servers={servers} id="s1" />)
  const field = node.querySelector<HTMLInputElement>('input[aria-label="First Key"]')
  if (field === null) throw new Error('no field')
  await act(async () => typeInto(field, 'sk-secret'))
  await press('Save')
  expect(field.value).toBe('sk-secret')
  expect(field.placeholder).toBe('Not set')
  const said = node.querySelectorAll('[role="alert"]')
  expect([...said].map((each) => each.textContent)).toEqual([FULL])
  // Under its own field, before the next one.
  expect(said[0]?.previousElementSibling?.contains(field)).toBe(true)
  full = false
  await press('Save')
  expect(field.value).toBe('')
  expect(field.placeholder).toBe('Saved')
  expect(node.querySelectorAll('[role="alert"]').length).toBe(0)
})

test('a new name the server refused is said', async () => {
  const server = { id: 's1', name: 'Phone', agents: [], phase: 'stopped', job: null } as const
  const versions = { system: null, localixd: null, agents: {}, refused: null }
  const offer = { layers: [], urgent: false }
  await draw(
    <ServerActs
      servers={{ rename: refuse } as unknown as PhoneServers}
      server={{ ...server, versions, offer } as unknown as PhoneServer}
      names={{} as AgentNames}
      removed={() => undefined}
    />,
  )
  await press('Rename')
  await press('Save')
  expect(toastNow()).toMatchObject({ text: FULL, look: 'error' })
})

test('a removal the server refused is said, and its question stays', async () => {
  let removed = 0
  const servers = { size: async () => 2_000_000, remove: refuse } as unknown as PhoneServers
  const done = () => void (removed += 1)
  await draw(
    <RemoveServer open servers={servers} id="s1" name="Phone" removed={done} close={done} />,
  )
  await press('Remove')
  expect(removed).toBe(0)
  expect(toastNow()).toMatchObject({ text: FULL, look: 'error' })
  expect(button('Remove')?.disabled).toBe(false)
})
