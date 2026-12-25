/**
 * The engine's step of a first start, on a computer whose app sets localixd up: nothing while the app
 * only looks for a copy, its progress while the first one comes, held until the computer answers and
 * its agents are known; one that did not come says why, with Try Again; none for a copy found.
 */
import type { Phase } from '@localix-code/contracts'
import { afterAll, afterEach, expect, test } from 'bun:test'
import { MotionGlobalConfig } from 'motion/react'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { useEngineStep } from '../src/first-run/engine-step.tsx'
import type { Keeper, KeeperTold } from '../src/home/keeper.ts'
import { NOTHING_TOLD } from '../src/home/keeper.ts'
import type { UiHost } from '../src/host.tsx'
import { HostProvider } from '../src/host.tsx'
import { SlotsProvider } from '../src/slots.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
MotionGlobalConfig.skipAnimations = true
afterAll(() => page.happyDOM.close())

let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  document.body.innerHTML = ''
})

const HOST = { listen: () => () => undefined, post: () => undefined } as unknown as UiHost

function Middle(props: { readonly phase: Phase; readonly settled: boolean }) {
  return useEngineStep(props.phase, props.settled) ?? <p>what comes next</p>
}

async function start(first: KeeperTold) {
  const heard = new Set<(told: KeeperTold) => void>()
  const asked: string[] = []
  const keeper = {
    told: async () => first,
    watch: (hear: (told: KeeperTold) => void) => {
      heard.add(hear)
      return () => heard.delete(hear)
    },
    install: async () => {
      asked.push('install')
      return first
    },
  } as unknown as Keeper
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  const draw = (phase: Phase, settled: boolean) =>
    act(async () =>
      root?.render(
        <HostProvider value={HOST}>
          <SlotsProvider value={{ keeper }}>
            <Middle phase={phase} settled={settled} />
          </SlotsProvider>
        </HostProvider>,
      ),
    )
  const tell = (told: Partial<KeeperTold>) =>
    act(async () => {
      for (const hear of heard) hear({ ...first, ...told })
    })
  await draw('starting', false)
  return { node, asked, draw, tell }
}

const HERE = { from: 'kept up to date by Localix Code' }

test('the first copy is seen from its start until the computer’s agents are known', async () => {
  const at = await start(NOTHING_TOLD)
  expect(at.node.textContent).toBe('what comes next')
  await at.tell({ installing: '0.20.0' })
  expect(at.node.querySelector('[role="progressbar"]')).not.toBeNull()
  await at.tell({ used: HERE, looking: false })
  expect(at.node.querySelector('[role="progressbar"]')).not.toBeNull()
  await at.draw('ready', false)
  expect(at.node.querySelector('[role="progressbar"]')).not.toBeNull()
  await at.draw('ready', true)
  expect(at.node.textContent).toBe('what comes next')
})

test('one that did not come says why, and is asked for again by one press', async () => {
  const at = await start({ ...NOTHING_TOLD, looking: false, failed: 'No network.' })
  expect(at.node.textContent).toContain('No network.')
  await act(async () => at.node.querySelector('button')?.click())
  expect(at.asked).toEqual(['install'])
})

test('a copy found, or an update of one, is no first start', async () => {
  const at = await start({ ...NOTHING_TOLD, used: HERE, installing: '0.21.0' })
  expect(at.node.textContent).toBe('what comes next')
})
