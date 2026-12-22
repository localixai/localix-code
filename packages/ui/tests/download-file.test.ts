/**
 * Remote file downloads (`download-file.ts`): filename extraction, browser anchor download, and
 * toast reporting when a file is missing or too large.
 */
import { afterEach, describe, expect, test } from 'bun:test'

import {
  canDownloadFiles,
  downloadFile,
  downloadName,
  setFileSaver,
} from '../src/files/download-file.ts'
import { resetDownloads } from '../src/files/download-store.ts'
import type { FilesPort } from '../src/files/files-port.ts'
import { dismissToast, toastNow } from '../src/toast/store.ts'

afterEach(() => {
  resetDownloads()
  setFileSaver(null)
  const current = toastNow()
  if (current) dismissToast(current.id)
})

const stubFiles = <Own extends Partial<FilesPort>>(over: Own) => ({
  root: '/work/app',
  open: async () => ({ text: 'hi', hash: 'h1' }),
  save: async () => ({ hash: 'h2' }),
  create: async () => null,
  rename: async () => null,
  remove: async () => null,
  search: async () => ({ matches: [], more: false }),
  ...over,
})

describe('downloadName and capability check', () => {
  test('extracts base filenames cleanly and detects downloadable ports', () => {
    expect(downloadName('src/index.ts')).toBe('index.ts')
    expect(downloadName('/tmp/out/app.apk')).toBe('app.apk')
    expect(downloadName('README.md')).toBe('README.md')
    expect(downloadName('/')).toBe('download')
    expect(canDownloadFiles(stubFiles({}))).toBe(false)
    expect(canDownloadFiles(stubFiles({ bytes: async () => ({ gone: true }) }))).toBe(false)
    expect(canDownloadFiles(stubFiles({ download: async () => ({ gone: true }) }))).toBe(true)
  })

  test('returns false cleanly when a file is gone or too large without throwing', async () => {
    expect(
      await downloadFile(stubFiles({ download: async () => ({ gone: true }) }), 'missing.bin'),
    ).toBe(false)
    expect(
      await downloadFile(
        stubFiles({ download: async () => ({ tooLarge: 200_000_000 }) }),
        'huge.bin',
      ),
    ).toBe(false)
  })

  test('formats saved toast with filename title, place and size detail, and Show action', async () => {
    let revealed = 0
    setFileSaver({
      begin: async () => ({
        write: async () => undefined,
        finish: async () => ({
          name: 'report.pdf',
          place: 'Downloads/Localix Code',
          reveal: () => {
            revealed += 1
          },
        }),
        abort: async () => undefined,
      }),
    })
    const files = stubFiles({
      download: async (_path, hooks) => {
        await hooks?.sink?.begin(13_312)
        await hooks?.sink?.write('AAAA')
        await hooks?.sink?.finish()
        return { streamed: 13_312 }
      },
    })
    expect(await downloadFile(files, '/docs/report.pdf')).toBe(true)
    const toast = toastNow()
    expect(toast?.text).toBe('Saved report.pdf')
    expect(toast?.detail).toBe('Downloads/Localix Code · 13 KB')
    expect(toast?.action?.label).toBe('Show')
    toast?.action?.run()
    expect(revealed).toBe(1)
  })
})
