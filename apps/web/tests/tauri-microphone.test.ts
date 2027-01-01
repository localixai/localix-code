/** The system's leave to hear the microphone is the shell's to tell, and a shell that cannot leaves it to the page. */
import { expect, test } from 'bun:test'

import { tauriMicrophone } from '../src/host/platform/tauri-microphone.ts'

/** What the page is told, asks and says where the shell answers so. */
async function hears(answer: () => Promise<unknown>): Promise<readonly unknown[]> {
  const asked: string[] = []
  const warned: string[] = []
  const invoke = (command: string) => (asked.push(command), answer())
  const microphone = tauriMicrophone({ invoke }, (text) => void warned.push(text))
  return [await microphone.mayHear(), asked, warned]
}

test('whether it may hear is the shell’s to say, and a shell that cannot leaves it to the page', async () => {
  const asks = ['microphone_heard']
  expect(await hears(() => Promise.resolve(false))).toEqual([false, asks, []])
  expect(await hears(() => Promise.resolve(true))).toEqual([true, asks, []])
  expect(await hears(() => Promise.reject(new Error('no such command')))).toEqual([
    true,
    asks,
    ['whether the microphone may be heard: Error: no such command'],
  ])
  expect(await hears(() => Promise.resolve(null))).toEqual([
    true,
    asks,
    ['whether the microphone may be heard: it could not be read'],
  ])
})
