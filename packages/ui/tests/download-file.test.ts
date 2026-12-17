/**
 * Remote file downloads (`download-file.ts`): filename extraction, browser anchor download, and
 * toast reporting when a file is missing or too large.
 */
import { describe, expect, test } from 'bun:test'

import { canDownloadFiles, downloadFile, downloadName } from '../src/files/download-file.ts'
import type { FilesPort } from '../src/files/files-port.ts'

const stubFiles = (over: Partial<FilesPort> = {}): FilesPort => ({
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
    expect(canDownloadFiles(stubFiles())).toBe(false)
    expect(canDownloadFiles(stubFiles({ bytes: async () => ({ gone: true }) }))).toBe(true)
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
})
