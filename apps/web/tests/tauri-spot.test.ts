/**
 * The small window over the shell's commands and events: what it tells is parsed as it is told, and what cannot be
 * read is said and never drawn.
 */
import { expect, test } from 'bun:test'

import type { SpotTold } from '@localix-code/ui'

import type { ShellCalls } from '../src/host/platform/port.ts'
import { tauriSpot } from '../src/host/platform/tauri-spot.ts'

const NOW = { session: null, project: '/w/shop', folder: '/w/shop', harness: null, options: [] }
const OPENED = { now: NOW, opening: 1, by: 'called' as const }
const PLACE = { deep: 600, long: 870, middle: 435, dock: 80, notch: null }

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
  const tell = (name: string, payload?: unknown) => hearers.get(`spot://${name}`)?.(payload)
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
  expect(asked).toEqual([['spot_hears', null]])
  tell('opened', OPENED)
  tell('touched', { opening: 1 })
  tell('unopened')
  tell('place', PLACE)
  tell('edge', { edge: 'left' })
  tell('closed')
  expect(heard).toEqual([
    { kind: 'opened', ...OPENED },
    { kind: 'touched', opening: 1 },
    { kind: 'unopened' },
    { kind: 'place', place: PLACE },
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
  tell('opened', { ...OPENED, now: { session: 1 } })
  tell('touched', {})
  tell('opened', { ...OPENED, by: 'chance' })
  tell('edge', { edge: 'middle' })
  expect(heard).toEqual([])
  expect(warned).toEqual([
    'spot://opened could not be read',
    'spot://touched could not be read',
    'spot://opened could not be read',
    'spot://edge could not be read',
  ])
})

test('what the page asks is the shell’s command of its name', async () => {
  const { spot, asked } = shell()
  const drawn = {
    edge: 'right',
    deep: 600,
    span: 300,
    open: true,
    keys: true,
    quiet: false,
  } as const
  spot.stands(drawn)
  spot.open('pointed')
  spot.leave(1, 'folds')
  expect(asked).toEqual([
    ['spot_stands', { drawn }],
    ['spot_open', { how: 'pointed' }],
    ['spot_leave', { opening: 1, how: 'folds' }],
  ])
})
