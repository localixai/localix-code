/**
 * The account gate as a person sees it and presses it, each step the first screen's look (the
 * lab's mark, the product's name, one sentence, its actions): the ways to sign in as equal rows
 * with what signing in shares said once under them, and why the last one did not finish; and a
 * stop that says why, with Try Again and Sign Out each doing what it says. This device joining
 * the account is the window's dialog (`join-ask.test.tsx`).
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { GateStage } from '../src/welcome/gate.tsx'
import { AccountGate, either, spacedCode } from '../src/welcome/gate.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(async () => {
  await page.happyDOM.close()
})

async function draw(stage: GateStage): Promise<HTMLElement> {
  const host = document.createElement('div')
  document.body.append(host)
  await act(async () => createRoot(host).render(<AccountGate stage={stage} />))
  return host
}

/** The first screen's sentence under the product's name. */
const lead = (host: HTMLElement) => host.querySelector('.lx-first-lead')?.textContent

const pressed = (host: HTMLElement, name: string): void => {
  const button = [...host.querySelectorAll('button')].find(
    (each) =>
      each.textContent === name || each.querySelector('.lx-first-row-label')?.textContent === name,
  )
  if (!button) throw new Error(`no ${name} in ${host.textContent}`)
  act(() => button.click())
}

test('six digits read as two groups of three, leading zeros kept; names as a sentence lists them', () => {
  expect(spacedCode(482913)).toBe('482 913')
  expect(spacedCode(7)).toBe('000 007')
  expect(either(['desk'])).toBe('desk')
  expect(either(['desk', 'box', 'studio'])).toBe('desk, box or studio')
})

test('signing in offers each way the host has, and says why the last one stopped', async () => {
  const started: string[] = []
  const host = await draw({
    kind: 'sign-in',
    signIn: { ways: ['github', 'google'], start: (way) => started.push(way) },
    refused: 'The sign-in was cancelled.',
  })
  expect(host.querySelector('h1')?.textContent).toBe('Localix Code')
  expect(host.querySelector('.lx-first-top > .lx-empty-mark')).not.toBeNull()
  // The sentence says what the product is; the rows say what to do.
  expect(lead(host)).toBe('Your coding agents on your computers')
  // The ways are equal, as they are to a person: rows of one kind, none the primary, and no
  // sentence repeated under each.
  const ways = [...host.querySelectorAll('.lx-gate-ways > button')]
  expect(ways.map((way) => way.querySelector('.lx-first-row-label')?.textContent)).toEqual([
    'Continue with GitHub',
    'Continue with Google',
  ])
  expect(new Set(ways.map((way) => way.className)).size).toBe(1)
  expect(ways.every((way) => way.querySelector('.lx-first-row-detail') === null)).toBe(true)
  // What signing in shares is said once, in the account service's own words.
  expect(host.querySelector('.lx-gate-promise')?.textContent).toBe(
    'We never post anything or read your repositories.',
  )
  pressed(host, 'Continue with Google')
  expect(started).toEqual(['google'])
  expect(host.querySelector('[role="status"]')?.textContent).toBe('The sign-in was cancelled.')
})

test('the first sign-in says nothing went wrong', async () => {
  const host = await draw({
    kind: 'sign-in',
    signIn: { ways: ['github'], start: () => undefined },
    refused: null,
  })
  expect(host.querySelector('[role="status"]')).toBeNull()
})

test('a host with machines of its own offers Not Now under the ways; a browser offers none', async () => {
  let later = 0
  const app = await draw({
    kind: 'sign-in',
    signIn: { ways: ['github'], start: () => undefined, later: () => (later += 1) },
    refused: null,
  })
  pressed(app, 'Not Now')
  expect(later).toBe(1)
  const browser = await draw({
    kind: 'sign-in',
    signIn: { ways: ['github'], start: () => undefined },
    refused: null,
  })
  expect([...browser.querySelectorAll('button')].map((each) => each.textContent)).not.toContain(
    'Not Now',
  )
})

test('a stop says why and offers Try Again and Sign Out', async () => {
  const done: string[] = []
  const host = await draw({
    kind: 'stopped',
    why: 'Start localixd on a computer of your account, then try again.',
    retry: () => done.push('retry'),
    signOut: () => done.push('out'),
  })
  expect(lead(host)).toContain('Start localixd')
  pressed(host, 'Try Again')
  pressed(host, 'Sign Out')
  expect(done).toEqual(['retry', 'out'])
})

test('a stop the host goes on from by itself says when, beside Try Again', async () => {
  const host = await draw({
    kind: 'stopped',
    why: 'Your Localix Account can’t be reached right now.',
    resumes: true,
    retry: () => undefined,
    signOut: () => undefined,
  })
  expect(host.textContent).toContain('This screen tries again by itself when you come back to it.')
  const quiet = await draw({
    kind: 'stopped',
    why: 'The codes did not match. Try again and check the code on both.',
    retry: () => undefined,
    signOut: () => undefined,
  })
  expect(quiet.textContent).not.toContain('by itself')
})

test('while the browser has the sign-in, where to finish it and nothing to press', async () => {
  const host = await draw({ kind: 'waiting' })
  expect(host.querySelector('h1')?.textContent).toBe('Finish in Your Browser')
  expect(lead(host)).toBe('This screen goes on by itself when you are signed in.')
  expect(host.querySelectorAll('button')).toHaveLength(0)
})
