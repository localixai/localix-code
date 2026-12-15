/**
 * The app's secrets kept by the shell: what the page keeps is in the shell's file after a new
 * start, each change goes in the order it was made, a forgotten name (Sign Out) leaves it, and a
 * write the shell refuses is said, not thrown into the page.
 */
import { expect, test } from 'bun:test'

import { keptStore } from '../src/host/phone/kept.ts'

/** The shell's file, as a map, and every write it was asked for. */
function fakeShell(start: Record<string, string> = {}) {
  const file = new Map(Object.entries(start))
  const writes: string[] = []
  return {
    file,
    writes,
    read: () => Promise.resolve(Object.fromEntries(file)),
    write: (name: string, value: string | null) => {
      writes.push(`${name}=${value}`)
      if (value === null) file.delete(name)
      else file.set(name, value)
      return Promise.resolve()
    },
  }
}

const settle = () => new Promise((done) => setTimeout(done, 0))

test('a refresh token outlives the app, and Sign Out takes it out of the file', async () => {
  const shell = fakeShell()
  const first = keptStore(await shell.read(), shell, () => undefined)
  first.setItem('localix.web.refresh', 'rt_1')
  first.setItem('localix.web.refresh', 'rt_2')
  await settle()
  expect(shell.writes).toEqual(['localix.web.refresh=rt_1', 'localix.web.refresh=rt_2'])

  // Android ended the process: the next start reads what the shell kept.
  const next = keptStore(await shell.read(), shell, () => undefined)
  expect(next.getItem('localix.web.refresh')).toBe('rt_2')
  next.removeItem('localix.web.refresh')
  expect(next.getItem('localix.web.refresh')).toBeNull()
  await settle()
  expect(shell.file.has('localix.web.refresh')).toBe(false)
})

test('nothing changed asks the shell nothing', async () => {
  const shell = fakeShell({ a: '1' })
  const store = keptStore(await shell.read(), shell, () => undefined)
  store.setItem('a', '1')
  store.removeItem('b')
  await settle()
  expect(shell.writes).toEqual([])
})

test('a write the shell refuses is said, and the next still goes', async () => {
  const said: string[] = []
  const shell = fakeShell()
  let refuse = true
  const store = keptStore(
    {},
    {
      write: (name, value) => {
        if (refuse) {
          refuse = false
          return Promise.reject(new Error('disk full'))
        }
        return shell.write(name, value)
      },
    },
    (text) => said.push(text),
  )
  store.setItem('a', '1')
  store.setItem('b', '2')
  await settle()
  await settle()
  expect(said).toEqual(['keeping a: Error: disk full'])
  expect(shell.file.get('b')).toBe('2')
  expect(store.getItem('a')).toBe('1')
})
