/**
 * Open Folder… where the folders are this computer's: the system's own panel, its folder opened as
 * the project; cancelled, nothing; the panel failing, the window's own folder browser instead.
 */
import { describe, expect, test } from 'bun:test'

import { openFolderWith } from '../src/window/open-folder.ts'

const settle = () => new Promise((done) => setTimeout(done, 0))

function rig(chosen: () => Promise<string | null>, here = true) {
  const opened: string[] = []
  const said: string[] = []
  let walked = 0
  const onDisk = here
    ? { reveal: () => {}, open: () => {}, chooseFolder: (_message: string) => chosen() }
    : undefined
  const open = openFolderWith(onDisk, {
    project: (path) => void opened.push(path),
    walk: () => void (walked += 1),
    warn: (text) => void said.push(text),
  })
  return { open, opened, said, walked: () => walked }
}

describe('Open Folder on this computer', () => {
  test("opens the folder chosen in the system's panel as the project", async () => {
    const it = rig(async () => '/Users/ana/app')
    it.open()
    await settle()
    expect(it.opened).toEqual(['/Users/ana/app'])
    expect(it.walked()).toBe(0)
  })

  test('opens nothing when the panel is cancelled', async () => {
    const it = rig(async () => null)
    it.open()
    await settle()
    expect(it.opened).toEqual([])
    expect(it.walked()).toBe(0)
  })

  test("falls back to the window's folder browser when the panel fails, and says why", async () => {
    const it = rig(async () => {
      throw new Error('no main thread')
    })
    it.open()
    await settle()
    expect(it.walked()).toBe(1)
    expect(it.said.join()).toContain('no main thread')
  })

  test("uses the window's folder browser where the folders are another machine's", () => {
    const it = rig(async () => '/x', false)
    it.open()
    expect(it.walked()).toBe(1)
  })
})
