/** Each chat's tool of the apps, kept by the page of the window over them: so many, the ones called last, and none that is at work is let go. */
import { expect, test } from 'bun:test'

import type { AppTool } from '../src/host/spot/app-programs.ts'
import { APP_TOOL } from '../src/host/spot/app-programs.ts'
import { toolsBy } from '../src/host/spot/spot-window.ts'

test('a tool stays the chat’s own for as long as it is at work, and the longest idle goes', async () => {
  const made: string[] = []
  let ends: (() => void) | null = null
  const toolOf = toolsBy((chat): AppTool => {
    made.push(chat)
    return {
      info: APP_TOOL,
      call: async ({ program }) => {
        if (program === 'waits') await new Promise<void>((done) => void (ends = done))
        const text = { text: '', isError: false }
        return program === 'goes on' ? { ...text, goesOn: true } : text
      },
    }
  })
  const waits = toolOf('waits').call({ program: 'waits' })
  await toolOf('goes on').call({ program: 'goes on' })
  await toolOf('idle').call({ program: 'over' })
  for (let at = 0; at < 40; at += 1) toolOf(`c${at}`)
  const before = made.length
  toolOf('waits')
  toolOf('goes on')
  expect(made).toHaveLength(before)
  toolOf('idle')
  expect(made.at(-1)).toBe('idle')
  ;(ends as (() => void) | null)?.()
  await waits
  // It was called again just now, and is among the last.
  toolOf('waits')
  expect(made.at(-1)).toBe('idle')
})
