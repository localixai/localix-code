/** Why nobody is heard any more, said in one notice: a refused microphone leads to where it is allowed, on an app that can show it. */
import { afterEach, expect, test } from 'bun:test'

import { dismissToast, toastNow } from '../src/toast/store.ts'
import { sayEnd } from '../src/voice/voice-ends.ts'
import { setWing } from '../src/wing/wing-on.ts'
import type { WingPort } from '../src/wing/wing-port.ts'

afterEach(() => dismissToast(toastNow()?.id ?? 0))
const none = () => undefined

test('a refused microphone has the way to the system’s page where the app can open it, and words alone elsewhere', async () => {
  sayEnd('microphone-refused')
  expect(toastNow()).toMatchObject({ text: 'The microphone is not allowed', look: 'error' })
  expect(toastNow()?.action).toBeUndefined()
  const asked: string[] = []
  const shell = {
    there: () => Promise.resolve({ reads: false, sees: false }),
    hear: () => none,
    on: none,
    full: none,
    allow: (what: string) => void asked.push(what),
  }
  const gone = setWing(shell as unknown as WingPort)
  await Promise.resolve()
  await Promise.resolve()
  sayEnd('microphone-refused')
  toastNow()?.action?.run()
  sayEnd('no-microphone')
  expect([asked, toastNow()?.action]).toEqual([['hears'], undefined])
  gone()
})
