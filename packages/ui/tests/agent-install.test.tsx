/**
 * The row of an agent being added, by what the daemon says of its step: how much of the download
 * is here once its size is known, with the bar filled by it; the step alone where it says no bytes
 * or no size; and the installing once all of it is here.
 */
import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import type { PrepStep, RegistryAgentView } from '@localix-code/contracts'
import { harnessId } from '@localix-code/contracts'

import { InstallRow } from '../src/home/agent-install.tsx'

const ID = harnessId('other-agent')
if (ID === null) throw new Error('not an agent id')

const AGENT: RegistryAgentView = {
  id: ID,
  name: 'Other Agent',
  version: '1.2.0',
  description: null,
  icon: null,
  install: null,
  unavailable: null,
  added: false,
}

const STEP: PrepStep = {
  kind: 'install',
  harness: ID,
  name: 'Other Agent',
  version: '1.2.0',
  state: 'running',
  error: null,
  received: null,
  size: null,
}

/** The row's words and its bar's percent, over these steps. */
function drawn(...steps: readonly PrepStep[]) {
  const row = renderToStaticMarkup(<InstallRow agent={AGENT} steps={steps} />)
  return {
    said: /lx-agents-said">([^<]*)/.exec(row)?.[1],
    percent: /aria-valuenow="(\d+)"/.exec(row)?.[1],
  }
}

test('a download with a size says how much is here, and the bar fills by it', () => {
  expect(drawn({ ...STEP, received: 122_000_000, size: 244_000_000 })).toEqual({
    said: 'Downloading 122 of 244 MB',
    percent: '50',
  })
  expect(drawn({ ...STEP, received: 243_900_000, size: 244_000_000 }).said).toBe(
    'Downloading 243 of 244 MB',
  )
})

test('with no bytes, or no size yet, the step alone is said', () => {
  const step = { said: 'Installing Other Agent 1.2.0…', percent: '0' }
  expect(drawn(STEP)).toEqual(step)
  expect(drawn({ ...STEP, received: 482_974 })).toEqual(step)
  expect(drawn({ ...STEP, received: 0, size: 0 })).toEqual(step)
})

test('once all of it is here the row says it installs, and the bar stays full', () => {
  expect(drawn({ ...STEP, received: 244_000_000, size: 244_000_000 })).toEqual({
    said: 'Installing Other Agent 1.2.0…',
    percent: '100',
  })
})

test('a step of several fills its own part of the bar', () => {
  const node: PrepStep = { ...STEP, kind: 'runtime', harness: null, state: 'done' }
  expect(drawn(node, { ...STEP, received: 50_000_000, size: 100_000_000 }).percent).toBe('75')
})
