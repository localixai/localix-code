/**
 * Downloads: native streaming saver integration, session ledger, quiet bar trigger with progress
 * ring, popover/drawer rows, toast action button, and large/binary file fallback card.
 */
import { afterAll, beforeEach, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { downloadFile, downloadMime, setFileSaver } from '../src/files/download-file.ts'
import {
  clearFinishedDownloads,
  downloadsNow,
  downloadsSummary,
  failDownload,
  finishDownload,
  resetDownloads,
  startDownload,
  updateDownloadProgress,
} from '../src/files/download-store.ts'
import { DownloadsButton } from '../src/files/downloads-menu.tsx'
import { FileFallback } from '../src/files/file-fallback.tsx'
import type { FilesPort } from '../src/files/files-port.ts'
import { dismissToast, showToast, toastNow } from '../src/toast/store.ts'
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

function stubFiles<Own extends Partial<FilesPort>>(overrides: Own) {
  return {
    root: '/work/app',
    open: async () => ({ note: 'This file is too large to show here.' }),
    save: async () => ({ hash: 'h1' }),
    create: async () => null,
    rename: async () => null,
    remove: async () => null,
    search: async () => ({ matches: [], more: false }),
    ...overrides,
  }
}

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

test('download store tracks progress, summary fraction, and keeps active rows when cleared', () => {
  const a = startDownload({ name: 'a.apk', path: '/a.apk' })
  const b = startDownload({ name: 'b.zip', path: '/b.zip' })
  updateDownloadProgress(a, 50, 100)
  updateDownloadProgress(b, 25, 100)
  expect(downloadsSummary(downloadsNow())).toEqual({ active: 2, fraction: 0.375 })

  finishDownload(a, { bytes: 100, place: 'Downloads/Localix Code' })
  failDownload(b, 'Network lost')
  expect(downloadsSummary(downloadsNow())).toEqual({ active: 0, fraction: null })

  const c = startDownload({ name: 'c.bin', path: '/c.bin' })
  clearFinishedDownloads()
  expect(downloadsNow().map((item) => item.id)).toEqual([c])
})

test('native FileSaver streams chunks and publishes an honest toast with Open action', async () => {
  const events: string[] = []
  let opened = 0
  setFileSaver({
    begin: async (name, mime, size) => {
      events.push(`begin:${name}:${mime}:${size}`)
      return {
        write: async (chunk) => {
          events.push(`write:${chunk}`)
        },
        finish: async () => {
          events.push('finish')
          return {
            name: 'Localix (1).apk',
            place: 'Downloads/Localix Code',
            open: () => {
              opened += 1
            },
          }
        },
        abort: async () => {
          events.push('abort')
        },
      }
    },
  })
  const files = stubFiles({
    download: async (_path, hooks) => {
      hooks?.onProgress?.(0, 6)
      await hooks?.sink?.begin(6)
      await hooks?.sink?.write('YWJj')
      hooks?.onProgress?.(3, 6)
      await hooks?.sink?.write('ZGVm')
      hooks?.onProgress?.(6, 6)
      await hooks?.sink?.finish()
      return { streamed: 6 }
    },
  })
  const ok = await downloadFile(files, '/dist/Localix.apk')
  expect(ok).toBe(true)
  expect(events).toEqual([
    'begin:Localix.apk:application/vnd.android.package-archive:6',
    'write:YWJj',
    'write:ZGVm',
    'finish',
  ])
  const row = downloadsNow()[0]
  expect(row?.name).toBe('Localix (1).apk')
  expect(row?.place).toBe('Downloads/Localix Code')
  expect(row?.phase).toBe('done')

  const toast = toastNow()
  expect(toast?.text).toBe('Saved Localix (1).apk')
  expect(toast?.detail).toBe('Downloads/Localix Code · 6 B')
  expect(toast?.action?.label).toBe('Open')
  toast?.action?.run()
  expect(opened).toBe(1)
})

test('native FileSaver aborts cleanly and reports failure when finish throws', async () => {
  let aborted = false
  setFileSaver({
    begin: async () => ({
      write: async () => undefined,
      finish: async () => {
        throw new Error('Disk full')
      },
      abort: async () => {
        aborted = true
      },
    }),
  })
  const files = stubFiles({
    download: async (_path, hooks) => {
      await hooks?.sink?.begin(4)
      await hooks?.sink?.write('AAAA')
      await hooks?.sink?.finish()
      return { streamed: 4 }
    },
  })
  expect(await downloadFile(files, '/a.bin')).toBe(false)
  expect(aborted).toBe(true)
  expect(downloadsNow()[0]?.phase).toBe('failed')
  expect(toastNow()?.look).toBe('error')
  expect(toastNow()?.text).toContain('Disk full')
})

test('DownloadsButton stays hidden when empty and opens list with Clear once populated', async () => {
  const empty = await mount(<DownloadsButton />)
  expect(empty.host.querySelector('button')).toBeNull()
  await empty.unmount()

  const id = startDownload({ name: 'report.pdf', path: '/report.pdf' })
  finishDownload(id, { bytes: 2048, place: 'Downloads' })
  const filled = await mount(<DownloadsButton />)
  const trigger = filled.host.querySelector<HTMLButtonElement>('button.lx-dl-trigger')
  expect(trigger).not.toBeNull()
  await act(async () => trigger?.click())
  expect(document.body.textContent).toContain('report.pdf')
  expect(document.body.textContent).toContain('Downloads')
  await filled.unmount()
})

test('downloadMime resolves APK, common document/archive types, media, and fallback', () => {
  expect(downloadMime('/dist/Localix.apk')).toBe('application/vnd.android.package-archive')
  expect(downloadMime('/docs/spec.PDF')).toBe('application/pdf')
  expect(downloadMime('bundle.zip')).toBe('application/zip')
  expect(downloadMime('archive.gz')).toBe('application/gzip')
  expect(downloadMime('archive.tar')).toBe('application/x-tar')
  expect(downloadMime('data.json')).toBe('application/json')
  expect(downloadMime('notes.txt')).toBe('text/plain')
  expect(downloadMime('README.md')).toBe('text/markdown')
  expect(downloadMime('rows.csv')).toBe('text/csv')
  expect(downloadMime('page.html')).toBe('text/html')
  expect(downloadMime('feed.xml')).toBe('application/xml')
  expect(downloadMime('shot.png')).toBe('image/png')
  expect(downloadMime('opaque.bin')).toBe('application/octet-stream')
})

test('silentToast suppresses success toast on save while still surfacing errors', async () => {
  setFileSaver({
    begin: async () => ({
      write: async () => undefined,
      finish: async () => ({ name: 'app.apk', place: 'Downloads/Localix Code' }),
      abort: async () => undefined,
    }),
  })
  const okFiles = stubFiles({
    download: async (_path, hooks) => {
      await hooks?.sink?.begin(4)
      await hooks?.sink?.write('AAAA')
      await hooks?.sink?.finish()
      return { streamed: 4 }
    },
  })
  expect(await downloadFile(okFiles, '/out/app.apk', { silentToast: true })).toBe(true)
  expect(toastNow()).toBeNull()

  const badFiles = stubFiles({
    download: async () => ({ gone: true }),
  })
  expect(await downloadFile(badFiles, '/out/missing.apk', { silentToast: true })).toBe(false)
  expect(toastNow()?.look).toBe('error')
})

test('FileFallback uses compact small buttons, Share action, and suppresses duplicate toast', async () => {
  let opened = 0
  let shared = 0
  setFileSaver({
    begin: async () => ({
      write: async () => undefined,
      finish: async () => ({
        name: 'app.apk',
        place: 'Downloads/Localix Code',
        open: () => {
          opened += 1
        },
        share: () => {
          shared += 1
        },
      }),
      abort: async () => undefined,
    }),
  })
  const files = stubFiles({
    download: async (_path, hooks) => {
      await hooks?.sink?.begin(1024)
      await hooks?.sink?.write('AAAA')
      await hooks?.sink?.finish()
      return { streamed: 1024 }
    },
  })
  const view = await mount(
    <FileFallback files={files} path="/out/app.apk" note="This file is too large to show here." />,
  )
  const downloadBtn = [...view.host.querySelectorAll('button')].find(
    (b) => b.textContent === 'Download',
  )
  expect(downloadBtn?.classList.contains('lx-button-small')).toBe(true)
  await act(async () => {
    downloadBtn?.click()
    await Promise.resolve()
  })

  expect(toastNow()).toBeNull()
  expect(view.host.textContent).toContain('Saved to Downloads/Localix Code')
  const buttons = [...view.host.querySelectorAll('button')]
  const labels = buttons.map((b) => b.textContent)
  expect(labels).toEqual(['Open', 'Share', 'Download Again'])
  expect(buttons.every((b) => b.classList.contains('lx-button-small'))).toBe(true)

  buttons.find((b) => b.textContent === 'Open')?.click()
  buttons.find((b) => b.textContent === 'Share')?.click()
  expect(opened).toBe(1)
  expect(shared).toBe(1)
  await view.unmount()
})

test('finishDownload clears retry closure while failDownload preserves it', () => {
  const doneId = startDownload({ name: 'done.bin', path: '/done.bin', retry: () => undefined })
  const failId = startDownload({ name: 'fail.bin', path: '/fail.bin', retry: () => undefined })
  finishDownload(doneId, { bytes: 128, place: 'Downloads' })
  failDownload(failId, 'Interrupted')
  const byId = new Map(downloadsNow().map((item) => [item.id, item]))
  expect(byId.get(doneId)?.retry).toBeUndefined()
  expect(byId.get(failId)?.retry).toBeTypeOf('function')
})

test('toast store preserves optional action callback and detail line', () => {
  let called = 0
  showToast('Saved app.apk', 'done', {
    detail: 'Downloads · 13 KB',
    action: {
      label: 'Show',
      run: () => {
        called += 1
      },
    },
  })
  expect(toastNow()?.detail).toBe('Downloads · 13 KB')
  expect(toastNow()?.action?.label).toBe('Show')
  toastNow()?.action?.run()
  expect(called).toBe(1)
})
