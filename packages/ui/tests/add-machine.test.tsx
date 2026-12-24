/**
 * Add a Machine as a person sees it: the one line another computer runs
 * to install localixd and join the account, its key made by the machine in use as the dialog
 * opens; a key that could not be made (the machine in use not reached) leaves the plain line, by
 * which that computer joins with a code. It is a story dialog, the app's picture in motion.
 */
import { JOIN_COMMAND } from '@localix-code/contracts'
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { AddMachine } from '../src/machines/add-machine.tsx'
import { joinLine } from '../src/first-run/computer-setup.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.happyDOM.close())

async function draw(enrollKey: () => Promise<string>): Promise<void> {
  document.body.innerHTML = ''
  const host = document.createElement('div')
  document.body.append(host)
  await act(async () =>
    createRoot(host).render(<AddMachine open close={() => undefined} enrollKey={enrollKey} />),
  )
}

test('the line installs localixd and joins it with the key', () => {
  expect(joinLine('lxe_abc')).toBe(
    'curl -fsSL https://dl.localix.ai/install.sh | sh -s -- --remote --enroll-key=lxe_abc',
  )
})

test('the line with the key the machine in use made', async () => {
  let made = 0
  await draw(() => {
    made += 1
    return Promise.resolve('lxe_abc')
  })
  expect(made).toBe(1)
  expect(document.body.textContent).toContain('--enroll-key=lxe_abc')
})

test('a key that could not be made leaves the plain line: that computer joins by a code', async () => {
  await draw(() => Promise.reject(new Error('localixd is not connected')))
  expect(document.body.textContent).not.toContain('could not make a key')
  expect(document.body.textContent).not.toContain('--enroll-key')
  expect(document.querySelector('.lx-command')?.textContent).toContain(JOIN_COMMAND)
})

test('it tells its story with the app’s picture, in motion', async () => {
  await draw(() => Promise.resolve('lxe_abc'))
  expect(document.querySelector('.lx-dialog-card[data-story] .lx-pic-live')).not.toBeNull()
})
