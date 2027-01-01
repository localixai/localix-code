/** Why nobody is heard any more, said in one notice: a refused microphone leads to where it is allowed, on an app that can show it. */
import { afterEach, expect, test } from 'bun:test'

import { dismissToast, toastNow } from '../src/toast/store.ts'
import { sayEnd } from '../src/voice/voice-ends.ts'
import { setMicrophone } from '../src/voice/microphone-leave.ts'

afterEach(() => dismissToast(toastNow()?.id ?? 0))

test('a refused microphone has the way to the system’s page where the app can open it, and words alone elsewhere', async () => {
  sayEnd('microphone-refused')
  expect(toastNow()).toMatchObject({ text: 'The microphone is not allowed', look: 'error' })
  expect(toastNow()?.action).toBeUndefined()
  const asked: string[] = []
  const gone = setMicrophone({
    allow: () => void asked.push('allow'),
    mayHear: () => Promise.resolve(false),
  })
  sayEnd('microphone-refused')
  toastNow()?.action?.run()
  sayEnd('no-microphone')
  expect([asked, toastNow()?.action]).toEqual([['allow'], undefined])
  gone()
})
