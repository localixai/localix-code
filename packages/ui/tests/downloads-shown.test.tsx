/**
 * How far a download is and what clears the list, read the same in every place a person sees them:
 * the list under a mouse and under a finger, and the file's own place while it comes; and a file
 * the browser saves whole, where the host saves none itself.
 */
import { afterAll, beforeEach, expect, spyOn, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { downloadFile, setFileSaver } from '../src/files/download-file.ts'
import {
  downloadsNow,
  failDownload,
  resetDownloads,
  startDownload,
  updateDownloadProgress,
} from '../src/files/download-store.ts'
import { DownloadsButton } from '../src/files/downloads-menu.tsx'
import { FileFallback } from '../src/files/file-fallback.tsx'
import type { FilesPort } from '../src/files/files-port.ts'
import { dismissToast, toastNow } from '../src/toast/store.ts'
import { openPage } from './support/page.ts'

const page = openPage()
const prevRaf = globalThis.requestAnimationFrame
const prevCancel = globalThis.cancelAnimationFrame
globalThis.requestAnimationFrame = (run: FrameRequestCallback) => (run(0), 0)
globalThis.cancelAnimationFrame = () => undefined

afterAll(async () => {
  resetDownloads()
  setFileSaver(null)
  globalThis.requestAnimationFrame = prevRaf
  globalThis.cancelAnimationFrame = prevCancel
  await page.happyDOM.close()
})

beforeEach(() => {
  resetDownloads()
  setFileSaver(null)
  const current = toastNow()
  if (current) dismissToast(current.id)
})

async function mount(node: React.ReactElement) {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  await act(async () => {
    root.render(node)
  })
  return {
    host,
    unmount: async () => {
      await act(async () => root.unmount())
      host.remove()
    },
  }
}

const button = (words: string) =>
  [...document.querySelectorAll('button')].find((each) => each.textContent?.trim() === words)

/** Runs `check` with a finger for the main pointer, or a mouse. */
async function pointed(finger: boolean, check: () => Promise<void>) {
  const was = globalThis.matchMedia
  const event = globalThis.CustomEvent
  // The drawer's dialog tells its layers by events of the page it is in.
  globalThis.CustomEvent = page.CustomEvent as unknown as typeof CustomEvent
  globalThis.matchMedia = ((query: string) => ({
    matches: finger && query === '(pointer: coarse)',
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof matchMedia
  await check().finally(() => {
    globalThis.matchMedia = was
    globalThis.CustomEvent = event
  })
}

for (const finger of [false, true])
  test(`Clear stands once in the list ${finger ? 'of a finger' : 'of a mouse'}, while something has ended`, async () => {
    await pointed(finger, async () => {
      const going = startDownload({ name: 'going.bin', path: '/going.bin' })
      const view = await mount(<DownloadsButton />)
      await act(async () =>
        view.host.querySelector<HTMLButtonElement>('button.lx-dl-trigger')?.click(),
      )
      expect(document.querySelectorAll('.lx-dl-row').length).toBe(1)
      expect(button('Clear')).toBeUndefined()
      await act(async () => {
        failDownload(startDownload({ name: 'ended.bin', path: '/ended.bin' }), 'Network lost')
      })
      expect(document.querySelectorAll('.lx-dl-row').length).toBe(2)
      expect(document.querySelectorAll('.lx-dl-head').length).toBe(finger ? 0 : 1)
      await act(async () => button('Clear')?.click())
      expect(downloadsNow().map((item) => item.id)).toEqual([going])
      expect(button('Clear')).toBeUndefined()
      await view.unmount()
    })
  })

const shares = () =>
  [...document.querySelectorAll('[role="progressbar"]')].map((bar) =>
    bar.getAttribute('aria-valuenow'),
  )

test('how far a download is reads the same in the list and over the file itself', async () => {
  const id = startDownload({ name: 'big.bin', path: '/big.bin' })
  const list = await mount(<DownloadsButton />)
  await act(async () => list.host.querySelector<HTMLButtonElement>('.lx-dl-trigger')?.click())
  const files = { download: async () => ({ gone: true }) } as unknown as FilesPort
  const view = await mount(<FileFallback files={files} path="/big.bin" note="Too large." />)
  const said = () => [
    document.querySelector('.lx-dl-meta')?.textContent,
    view.host.querySelector('.lx-file-fallback-meta')?.textContent,
  ]
  expect(said()).toEqual(['Downloading…', 'Downloading…'])
  expect(shares()).toEqual([null, null])
  await act(async () => updateDownloadProgress(id, 1024, 4096))
  expect(said()).toEqual(['25% · 1 KB of 4 KB', '25% · 1 KB of 4 KB'])
  expect(shares()).toEqual(['25', '25'])
  await view.unmount()
  await list.unmount()
})

test('with no native saver the browser saves the file whole', async () => {
  const saved: string[] = []
  const urls = spyOn(URL, 'createObjectURL').mockReturnValue('blob:file')
  const pressed = (event: Event) => {
    const anchor = event.target as HTMLAnchorElement
    saved.push(`${anchor.download} ${anchor.getAttribute('href')}`)
    event.preventDefault()
  }
  document.addEventListener('click', pressed)
  const files = { download: async () => ({ data: new Uint8Array([1, 2, 3]) }) }
  expect(await downloadFile(files, '/out/app.bin')).toBe(true)
  document.removeEventListener('click', pressed)
  urls.mockRestore()
  expect(saved).toEqual(['app.bin blob:file'])
  expect(downloadsNow()[0]).toMatchObject({ phase: 'done', done: 3, place: 'Downloads' })
  expect(toastNow()?.text).toBe('Downloaded app.bin (3 B)')
})
