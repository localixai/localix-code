/**
 * The end of the composer's row under a hand that presses twice: what comes up there by itself, Stop after Send, the microphone after
 * Stop, does not take the second press for its own.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import type { SessionView } from '@localix-code/contracts'
import { sessionId } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { Toolbar } from '../src/composer/toolbar.tsx'
import { HostProvider } from '../src/host.tsx'
import { MEANT_AFTER } from '../src/lib/meant.ts'
import { createPageStore } from '../src/page/store.ts'
import { SlotsProvider } from '../src/slots.tsx'
import { VoiceProvider } from '../src/voice/voice-context.tsx'
import { openPage } from './support/page.ts'
import { QUIET } from './support/quiet-voice.ts'

const page = openPage()
let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ''
})
afterAll(() => page.close())

const nothing = () => undefined
const SESSION = {
  id: sessionId('s1'),
  open: 'live',
  turn: { state: 'idle', since: 1, stopReason: null },
  commands: [],
  options: [],
  items: [],
  usage: null,
} as unknown as SessionView
const HERE = {
  engine: { at: 'ready' },
  packs: [],
  languages: ['en'],
  microphone: true,
  speech: null,
  hears: null,
} as const

/** The row as it stands, and what was pressed in it. */
function row() {
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  const { host } = createPageStore({ post: nothing, saved: null, save: nothing })
  const pressed: string[] = []
  const stands = (at: 'empty' | 'send' | 'stop') =>
    act(async () =>
      root?.render(
        <HostProvider value={host}>
          <SlotsProvider value={{ microphone: 'computer' }}>
            <VoiceProvider view={HERE}>
              <Toolbar
                session={SESSION}
                harnesses={[]}
                settings={EMPTY_STATE.settings}
                sent={0}
                queues={false}
                modelOpen={false}
                press={() => pressed.push(at)}
                mention={nothing}
                command={nothing}
                restore={nothing}
                setModelOpen={nothing}
                stop={at === 'stop'}
                ready={at === 'send'}
                voice={{ ...QUIET, start: () => pressed.push('speak') }}
              />
            </VoiceProvider>
          </SlotsProvider>
        </HostProvider>,
      ),
    )
  /** A press as a mouse makes it, on the last button of the row or on one by its name. */
  const press = (name?: string) =>
    act(async () => {
      const last = [...node.querySelectorAll('.lx-composer-foot button')]
        .filter((one) => name === undefined || one.getAttribute('aria-label') === name)
        .at(-1)
      const how = { bubbles: true, button: 0, detail: 1 }
      last?.dispatchEvent(new page.PointerEvent('pointerdown', how) as unknown as Event)
      last?.dispatchEvent(new page.MouseEvent('click', how) as unknown as Event)
    })
  return { stands, press, pressed }
}
const later = () => Bun.sleep(MEANT_AFTER + 20)

test('a message sent by a double click is not stopped by its second press', async () => {
  const { stands, press, pressed } = row()
  await stands('send')
  await press()
  await stands('stop')
  await press()
  expect(pressed).toEqual(['send'])
  await later()
  await press()
  expect(pressed).toEqual(['send', 'stop'])
})

test('nor does a double click on Stop begin to listen', async () => {
  const { stands, press, pressed } = row()
  await stands('stop')
  await press()
  await stands('empty')
  await press()
  expect(pressed).toEqual(['stop'])
  await later()
  await press()
  expect(pressed).toEqual(['stop', 'speak'])
})

test('what the person has written is sent as soon as they press', async () => {
  const { stands, press, pressed } = row()
  await stands('empty')
  await stands('send')
  await press()
  expect(pressed).toEqual(['send'])
})

test('the microphone beside a button that has just come is pressed at once', async () => {
  const { stands, press, pressed } = row()
  await stands('empty')
  await stands('send')
  await press('Speak')
  expect(pressed).toEqual(['speak'])
})
