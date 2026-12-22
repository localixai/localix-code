/**
 * About This Computer (`machines/machine-about.tsx`): the system by its own name for its release,
 * else by its family's, with its chip; nothing where the computer did not say; and no word of the
 * agents, which have a page of their own.
 */
import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import type { ViewState } from '@localix-code/contracts'
import { harnessId } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { MachineAbout } from '../src/machines/machine-about.tsx'

const SYSTEM: NonNullable<ViewState['system']> = {
  name: 'Studio',
  os: 'macos',
  osName: null,
  arch: 'arm64',
  hostname: 'studio.local',
  cpus: 10,
  memory: 32 * 2 ** 30,
  home: '/Users/ana',
}

const claude = harnessId('claude')
if (claude === null) throw new Error('not an id')
const STATE: ViewState = {
  ...EMPTY_STATE,
  connection: {
    ...EMPTY_STATE.connection,
    harnesses: [
      {
        id: claude,
        name: 'Claude Code',
        icon: null,
        state: 'ready',
        source: null,
        removable: false,
        signIn: [],
      },
    ],
  },
}

const about = (system: ViewState['system']): string =>
  renderToStaticMarkup(
    <MachineAbout
      state={{ ...STATE, system }}
      entry={{ id: 'this', name: 'Studio', detail: '', way: 'this' }}
      back={() => undefined}
    />,
  )

test('the system reads by its release, else by its family, with its chip', () => {
  expect(about({ ...SYSTEM, osName: 'macOS 26.2' })).toContain('>macOS 26.2 · arm64<')
  expect(about(SYSTEM)).toContain('>macOS · arm64<')
  expect(about({ ...SYSTEM, os: 'freebsd' })).toContain('>freebsd · arm64<')
  expect(about(null)).not.toContain('>System<')
})

test('says nothing of the agents', () => {
  expect(about(SYSTEM)).not.toContain('Claude Code')
})
