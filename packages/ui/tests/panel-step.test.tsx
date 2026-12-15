/**
 * A page that holds pages of its own puts its step before theirs (TERM-137): a machine's Log claims
 * the head as "This Mac › Log", so the section's head reads "Machines › This Mac › Log" and each
 * step goes back to where it names; letting go lets the whole path go.
 */
import { afterAll, expect, test } from 'bun:test'
import { act, useLayoutEffect } from 'react'
import { createRoot } from 'react-dom/client'

import type { PanelHead } from '../src/home/panel-head.tsx'
import { PanelHeadContext, StepScope, usePanelHead } from '../src/home/panel-head.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.close())

function Claims({ title }: { readonly title: string }) {
  const claim = usePanelHead()
  useLayoutEffect(() => {
    claim?.([{ title, back: () => undefined }])
    return () => claim?.([])
  }, [claim, title])
  return null
}

test("a page's pages claim the head after its step, and let go of the whole path", async () => {
  const heard: (readonly PanelHead[])[] = []
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  const step = { title: 'This Mac', back: () => undefined }
  const draw = (shown: boolean) =>
    root.render(
      <PanelHeadContext.Provider value={(path) => void heard.push(path)}>
        <StepScope step={step}>{shown ? <Claims title="Log" /> : null}</StepScope>
      </PanelHeadContext.Provider>,
    )
  await act(async () => draw(true))
  expect(heard.at(-1)?.map((each) => each.title)).toEqual(['This Mac', 'Log'])
  await act(async () => draw(false))
  expect(heard.at(-1)).toEqual([])
  await act(async () => root.unmount())
})
