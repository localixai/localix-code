//! Settings' localixd says which copy the chats use and where it is from, lets the person choose
//! another or go back to the one found, and lists the agents with what each needs.
import { expect, test } from 'bun:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Localixd, daemonTitle } from './localixd-section'
import type { Daemon } from './settings-types'

const html = (daemon: Daemon) => renderToStaticMarkup(<Localixd daemon={daemon} post={() => {}} />)

test('the copy in use is named with its version, where it is from, and its path', () => {
  const page = html({
    version: '0.1.2',
    from: 'kept up to date by Localix Code',
    path: '~/.localixd/bin/localixd',
    agents: [
      { id: 'claude-acp', name: 'Claude Code', says: 'Ready', ok: true },
      {
        id: 'codex-acp',
        name: 'Codex',
        says: 'Needs codex-acp, which is not installed',
        ok: false,
      },
    ],
  })
  expect(page).toContain('localixd 0.1.2')
  expect(page).toContain(
    'Kept up to date by Localix Code: <span class="path">~/.localixd/bin/localixd</span>',
  )
  expect(page).toContain('Found on its own')
  expect(page).toContain('Claude Code</b><small>Ready')
  expect(page).toContain('<small class="off">Needs codex-acp, which is not installed')
  expect(page).toContain('aria-label="Use the One Found" title="Use the One Found" disabled=""')
})

test('a chosen copy is shown with the way back to the one found', () => {
  const page = html({
    version: '0.2.0',
    from: 'chosen in Settings',
    path: '/opt/l',
    chosen: '/opt/l',
    agents: [],
  })
  expect(page).toContain('<span class="path">/opt/l</span>')
  expect(page).toContain('aria-label="Use the One Found" title="Use the One Found">')
  expect(page).toContain('None yet: localixd sets up the ones on your PATH.')
})

test('no localixd yet, and one being looked for, are said plainly', () => {
  expect(daemonTitle(null)).toBe('localixd is not installed')
  expect(daemonTitle({ reading: true })).toBe('Looking for localixd…')
  expect(html({ agents_failed: 'No localixd yet: a chat installs it as it opens.' })).toContain(
    'No localixd yet: a chat installs it as it opens.',
  )
})
