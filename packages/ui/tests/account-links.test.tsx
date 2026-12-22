/**
 * The pages the Localix Account opens from Settings, each in the person's own browser: the sign-in
 * page, which they asked for by pressing Sign In, so it asks no more; and the account's own page.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import type { LocalixAccountView } from '@localix-code/contracts'
import { NO_ACCOUNT } from '@localix-code/contracts'

import { AccountBody } from '../src/home/account-section.tsx'
import type { UiHost } from '../src/host.tsx'
import { HostProvider } from '../src/host.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.close())

let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ''
})

/** The one link the account draws: its words and where and how it opens. */
async function linkOf(account: Partial<LocalixAccountView>) {
  const host = { post: () => undefined, signal: () => undefined } as unknown as UiHost
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  await act(async () =>
    root?.render(
      <HostProvider value={host}>
        <AccountBody account={{ ...NO_ACCOUNT, ...account }} />
      </HostProvider>,
    ),
  )
  const [link, ...more] = [...node.querySelectorAll('a')]
  expect(more).toEqual([])
  return {
    words: link?.textContent,
    look: link?.className,
    href: link?.getAttribute('href'),
    target: link?.getAttribute('target'),
    rel: link?.getAttribute('rel'),
    asked: link?.hasAttribute('data-lx-asked'),
  }
}

const OUTSIDE = { target: '_blank', rel: 'noreferrer' }

test('a sign-in begun offers its page again, as the primary, asked for already', async () => {
  const attempt = { url: 'https://id.localix.ai/device', userCode: 'ABCD-EFGH' }
  expect(await linkOf({ state: 'signingIn', attempt } as never)).toEqual({
    words: 'Open Sign-In Page',
    look: 'lx-button lx-button-ink',
    href: attempt.url,
    asked: true,
    ...OUTSIDE,
  })
})

test('signed in, Manage opens the account’s own page', async () => {
  const issuer = 'https://id.localix.ai'
  expect(await linkOf({ state: 'signedIn', name: 'Ana', issuer })).toEqual({
    words: 'Manage…',
    look: 'lx-button lx-button-quiet',
    href: issuer,
    asked: false,
    ...OUTSIDE,
  })
})
