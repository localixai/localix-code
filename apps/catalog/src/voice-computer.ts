/**
 * The computer that hears in the catalogue: from the moment a voice begins it tells what a real engine
 * told (`voice-heard.ts`), at its own pace.
 */
import { VOICE_HEARD, VOICE_HEARD_END } from '@localix-code/fixtures'
import type { createPageStore } from '@localix-code/ui'

type HostMessage = Parameters<ReturnType<typeof createPageStore>['receive']>[0]
type Post = Parameters<typeof createPageStore>[0]['post']

/** When its last word is told. */
export const LAST = VOICE_HEARD.at(-1)?.[0] ?? 0

/** Tells the recorded voice from the moment one begins, up to `until`. */
export function computer(tell: (message: HostMessage) => void, until = LAST): Post {
  let timers: ReturnType<typeof setTimeout>[] = []
  const stop = (): void => {
    for (const timer of timers) clearTimeout(timer)
    timers = []
  }
  const acts: Readonly<Record<string, (id: string) => void>> = {
    'voice.cancel': stop,
    'voice.finish': (id) => {
      stop()
      const said = { at: 'finished', text: VOICE_HEARD_END.text } as const
      timers = [setTimeout(() => tell({ type: 'voice', id, said }), 90)]
    },
    'voice.start': (id) => {
      let open = ''
      for (const [at, level, words] of VOICE_HEARD) {
        if (at > until) break
        open = words ?? open
        const said = { at: 'heard', settled: '', open, level, done: null } as const
        timers.push(setTimeout(() => tell({ type: 'voice', id, said }), at))
      }
    },
  }
  return (intent) => {
    if ('id' in intent && typeof intent.id === 'string') acts[intent.type]?.(intent.id)
  }
}
