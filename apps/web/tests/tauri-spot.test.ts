/**
 * The small window over the shell's commands and events: the app it stands over is parsed as it is told, and what cannot be
 * read is said and never drawn.
 */
import { expect, test } from 'bun:test'

import type { SpotTold } from '@localix-code/ui'

import type { ShellCalls } from '../src/host/platform/port.ts'
import { tauriSpot } from '../src/host/platform/tauri-spot.ts'

const APP = { id: 'com.apple.Safari', name: 'Safari' }
const NOW = { session: null, project: '/w/shop', folder: '/w/shop', harness: null, options: [] }
const OPENED = { app: APP, now: NOW, opening: 1, from: 's1', asked: true }

function shell(answer: (command: string) => Promise<unknown> = () => Promise.resolve(null)) {
  const asked: (readonly [string, unknown])[] = []
  const hearers = new Map<string, (payload: unknown) => void>()
  const warned: string[] = []
  const calls: ShellCalls = {
    invoke: (command, args) => {
      asked.push([command, args ?? null])
      return answer(command)
    },
    listen: async (event, heard) => {
      hearers.set(event, heard)
      return () => void hearers.delete(event)
    },
  }
  const spot = tauriSpot(calls, (text) => warned.push(text))
  const tell = (name: string, payload?: unknown) => hearers.get(`anywhere://${name}`)?.(payload)
  return { spot, asked, warned, hearers, tell }
}

const turns = async () => {
  for (let at = 0; at < 6; at += 1) await Promise.resolve()
}

test('what the shell tells is heard until stopped, once the page says it hears', async () => {
  const { spot, asked, tell, hearers } = shell()
  const heard: SpotTold[] = []
  const stop = spot.hear((told) => heard.push(told))
  await turns()
  expect(asked).toEqual([['anywhere_hears', null]])
  tell('opened', OPENED)
  tell('touched', { opening: 1 })
  tell('unopened')
  tell('edge', { edge: 'left' })
  tell('closed')
  expect(heard).toEqual([
    { kind: 'opened', ...OPENED },
    { kind: 'touched', opening: 1 },
    { kind: 'unopened' },
    { kind: 'edge', edge: 'left' },
    { kind: 'closed' },
  ])
  stop()
  await turns()
  expect(hearers.size).toBe(0)
})

test('what cannot be read is said and never told to the page', async () => {
  const { spot, tell, warned } = shell()
  const heard: SpotTold[] = []
  spot.hear((told) => heard.push(told))
  await turns()
  tell('opened', { ...OPENED, app: { id: 1 } })
  tell('touched', {})
  tell('edge', { edge: 'middle' })
  expect(heard).toEqual([])
  expect(warned).toEqual([
    'anywhere://opened could not be read',
    'anywhere://touched could not be read',
    'anywhere://edge could not be read',
  ])
})

test('the picture of an app is an address, and one that is not there fails', async () => {
  const there = shell(() => Promise.resolve('data:image/png;base64,aGk='))
  expect(await there.spot.icon(APP)).toBe('data:image/png;base64,aGk=')
  expect(there.asked).toEqual([['anywhere_icon', { app: APP }]])
  expect(await shell().spot.icon(APP).catch(String)).toBe('Error: the picture could not be read')
})
