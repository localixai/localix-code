/**
 * The touch "+" bottom sheet (`add-sheet.tsx`): Camera, Photos and Files post typed attach
 * intents synchronously on tap, while Add Context… and Use a Command close the sheet and run
 * their action.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { AttachKind } from '@localix-code/contracts'

import { AddSheet } from '../src/composer/add-sheet.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(async () => {
  await page.happyDOM.close()
})

async function clickControl(label: string) {
  const control = [...document.querySelectorAll<HTMLElement>('button, [role="menuitem"]')].find(
    (el) => el.textContent?.includes(label),
  )
  expect(control).toBeDefined()
  await act(async () => {
    control?.click()
  })
}

test('renders Camera, Photos, Files cards and posts typed attach kinds on tap', async () => {
  const attached: AttachKind[] = []
  let closed = 0
  let contextRuns = 0
  let commandRuns = 0

  const node = document.createElement('div')
  document.body.append(node)
  const root = createRoot(node)
  await act(async () => {
    root.render(
      <AddSheet
        open
        close={() => {
          closed += 1
        }}
        canAttach
        onAttach={(kind) => attached.push(kind)}
        onContext={() => {
          contextRuns += 1
        }}
        onCommand={() => {
          commandRuns += 1
        }}
      />,
    )
  })

  await clickControl('Camera')
  await clickControl('Photos')
  await clickControl('Files')
  await clickControl('Add Context…')
  await clickControl('Use a Command')

  expect(attached).toEqual(['camera', 'photos', 'files'])
  expect(contextRuns).toBe(1)
  expect(commandRuns).toBe(1)
  expect(closed).toBe(5)

  await act(async () => root.unmount())
  node.remove()
})
