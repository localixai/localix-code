/**
 * The microphone listens for as long as it is held, and a hold may end before the browser has opened it: nothing
 * was said by then, and no microphone is left open. A short press only begins, whenever the browser opens it. The browser's side is
 * played by hand.
 */
import { afterAll, afterEach, beforeEach, expect, test } from 'bun:test'
import type { Intent, SessionView } from '@localix-code/contracts'
import { sessionId } from '@localix-code/contracts'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { ComposerField } from '../src/composer/composer-field.tsx'
import { useComposer } from '../src/composer/use-composer.ts'
import { HostProvider } from '../src/host.tsx'
import { createPageStore } from '../src/page/store.ts'
import type { Small } from '../src/slots.tsx'
import { SlotsProvider } from '../src/slots.tsx'
import { recordsOn } from '../src/voice/recording.ts'
import { useVoiceAround } from '../src/voice/voice-around.ts'
import { VoiceButton } from '../src/voice/voice-button.tsx'
import { VoiceProvider } from '../src/voice/voice-context.tsx'
import { pageChannel } from '../src/lib/page-channel.ts'
import { openPage } from './support/page.ts'

const page = openPage()
globalThis.requestAnimationFrame = (run) => page.requestAnimationFrame(run) as unknown as number
globalThis.cancelAnimationFrame = (at) => page.cancelAnimationFrame(at as never)
const real = { match: globalThis.matchMedia, AudioContext: globalThis.AudioContext }
globalThis.matchMedia = page.matchMedia.bind(page) as unknown as typeof matchMedia

const node = () => ({
  connect: () => undefined,
  disconnect: () => undefined,
  addEventListener: () => undefined,
})
globalThis.AudioContext = class {
  readonly state = 'running'
  readonly destination = {}
  readonly createMediaStreamSource = node
  readonly createScriptProcessor = node
  readonly close = async () => undefined
} as unknown as typeof AudioContext

let root: Root | null = null
let open = 0
let gives: () => void = () => undefined
beforeEach(() => {
  open = 0
  const stop = () => void (open -= 1)
  const getUserMedia = () =>
    new Promise((resolve) => {
      gives = () => {
        open += 1
        resolve({ getTracks: () => [{ stop }] })
      }
    })
  Object.defineProperty(page.navigator, 'mediaDevices', {
    value: { getUserMedia },
    configurable: true,
  })
})
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ''
})
afterAll(async () => {
  globalThis.matchMedia = real.match
  globalThis.AudioContext = real.AudioContext
  await page.happyDOM.close()
})

const id = sessionId('s1')
if (id === null) throw new Error('no id')
const SESSION = {
  id,
  open: 'live',
  turn: { state: 'idle', since: 1, stopReason: null },
  commands: [],
} as unknown as SessionView
const HERE = {
  engine: { at: 'ready' },
  packs: [],
  languages: ['en'],
  microphone: true,
  speech: null,
  hears: null,
} as const

let composer: ReturnType<typeof useComposer>
function Chat() {
  composer = useComposer(SESSION, {
    enterSends: true,
    implicitContext: false,
    openModel: () => undefined,
  })
  useVoiceAround(composer.voice, false, SESSION.id)
  return (
    <>
      <ComposerField c={composer} commands={[]} activeId={undefined} underWay />
      {composer.voice.phase === 'idle' ? <VoiceButton voice={composer.voice} /> : null}
    </>
  )
}

/** A pointer's event, `after` so many ms from the first. */
const points = (type: string, at: EventTarget | null, after = 0, pointerId = 1) =>
  act(async () => {
    const event = new page.PointerEvent(type, { bubbles: true, button: 0, pointerId })
    Object.defineProperty(event, 'timeStamp', { value: 1000 + after })
    at?.dispatchEvent(event as unknown as Event)
  })

async function chat() {
  const posted: Intent[] = []
  const store = createPageStore({
    post: (intent) => void posted.push(intent),
    saved: null,
    save: () => undefined,
  })
  const place = document.createElement('div')
  document.body.append(place)
  root = createRoot(place)
  const draws = (held: boolean) =>
    act(async () => {
      const small = { held, heard: () => undefined, fell: () => undefined, names: [] }
      root?.render(
        <HostProvider value={store.host}>
          <SlotsProvider value={{ small: small as unknown as Small }}>
            <VoiceProvider view={HERE}>
              <Chat />
            </VoiceProvider>
          </SlotsProvider>
        </HostProvider>,
      )
    })
  await draws(false)
  return {
    draws,
    writes: (text: string) => store.host.writeDraft('s1', { ...store.host.readDraft('s1'), text }),
    presses: () => points('pointerdown', document.querySelector('[aria-label="Speak"]')),
    lets: (after: number, how = 'pointerup', pointer = 1) => points(how, window, after, pointer),
    opens: () => act(async () => gives()),
    went: () => posted.map(({ type }) => type).filter((type) => type.startsWith('voice.')),
    now: () => [composer.voice.phase, open] as const,
  }
}

test('a hold that ends before the browser has opened the microphone leaves none open', async () => {
  const it = await chat()
  await it.presses()
  expect(it.now()).toEqual(['opening', 0])
  await it.lets(600)
  expect(it.now()).toEqual(['idle', 0])
  await it.opens()
  expect([it.now(), it.went().includes('voice.start')]).toEqual([['idle', 0], false])
})

test('a short press only begins, and one held ends as it is let go', async () => {
  const it = await chat()
  await it.presses()
  await it.lets(100)
  await it.opens()
  expect(it.now()).toEqual(['listening', 1])
  await act(async () => composer.voice.cancel())
  await it.presses()
  await it.opens()
  // Another finger is not the one that holds it.
  await it.lets(700, 'pointerup', 2)
  expect(it.now()).toEqual(['listening', 1])
  await it.lets(900)
  expect(it.now()).toEqual(['finishing', 0])
})

test('a press the system takes away ends it, and the next one anywhere does nothing to a new voice', async () => {
  const it = await chat()
  await it.presses()
  await it.lets(100, 'pointercancel')
  await it.opens()
  expect(it.now()).toEqual(['idle', 0])
  await act(async () => composer.voice.start())
  await it.opens()
  await it.lets(5000)
  expect(it.now()).toEqual(['listening', 1])
})

test('the key of the window let go before the microphone has opened leaves none open, however long it was held', async () => {
  const it = await chat()
  await it.draws(true)
  expect(it.now()).toEqual(['opening', 0])
  await act(async () => Bun.sleep(1100))
  await it.draws(false)
  await it.opens()
  expect(it.now()).toEqual(['idle', 0])
})

test('a message spoken in another window goes on here: that one ends as this one listens, and what it wrote stands first', async () => {
  const it = await chat()
  const other = pageChannel('localix-call')
  const heard: unknown[] = []
  other.hear((said) => void heard.push(said))
  await act(async () => recordsOn('another'))
  expect(it.now()).toEqual(['idle', 0])
  await act(async () => recordsOn('s1'))
  expect(it.now()).toEqual(['opening', 0])
  await act(async () => Bun.sleep(20))
  expect(heard).toEqual([])
  await it.opens()
  await act(async () => Bun.sleep(20))
  expect([it.now(), heard]).toEqual([['listening', 1], [{ here: true }]])
  // The words of the other window come with the draft, before those that are heard.
  await act(async () => composer.voice.dictation.hear('and then', ''))
  await act(async () => it.writes('First this'))
  expect(composer.field.current?.spokenAt()).toBe('First this'.length)
  expect(document.querySelector('.lx-voice-words')?.textContent).toBe(' and then')
  // And back: heard in the other window, it ends here, and its last words are waited for.
  await act(async () => {
    other.say({ here: true })
    await Bun.sleep(20)
  })
  other.close()
  expect([it.now(), it.went().at(-1)]).toEqual([['finishing', 0], 'voice.finish'])
})
