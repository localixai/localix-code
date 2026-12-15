/**
 * A terminal asked for on a device the machine gives no shell: the window's dialog names the
 * machine and gives the one command that allows this device a shell there, to copy; Done closes.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { allowShell, ShellOff } from '../src/workspace/shell-off.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(async () => {
  await page.happyDOM.close()
})

test('the command allows this device a shell, as localixd devices takes it', () => {
  expect(allowShell('4c769ca1')).toBe('localixd devices allow 4c769ca1 terminals.shell')
})

test('the dialog names the machine and holds the command; Done closes it', async () => {
  let closed = 0
  const host = page.document.createElement('div')
  page.document.body.append(host)
  const root = createRoot(host as unknown as HTMLElement)
  await act(async () =>
    root.render(<ShellOff device="4c769ca1" machine="Studio" close={() => (closed += 1)} />),
  )
  const dialog = page.document.querySelector('[role="alertdialog"]')
  expect(dialog?.textContent).toContain('Studio lets this device work with its agents')
  expect(dialog?.textContent).toContain('localixd devices allow 4c769ca1 terminals.shell')
  const done = [...(dialog?.querySelectorAll('button') ?? [])].find(
    (button) => button.textContent === 'Done',
  )
  await act(async () => {
    ;(done as unknown as HTMLButtonElement).click()
  })
  expect(closed).toBe(1)
  await act(async () => root.unmount())
})
