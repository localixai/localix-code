/** Keys pressed in an app of the person's, all at once, or once they have said yes where the agent asks for that. */
import { readActed, readPressed } from '@localix-code/hands'

import { forChosen, keysOf } from './app-asked.ts'
import type { Args } from './app-known.ts'
import type { Word } from './app-word.ts'

/** `came`: what there is to say of the word they gave, and of an app that has come in front by them. */
export function keysIn(ask: (what: string, args: Args) => Promise<unknown>, word: Word) {
  return async (keys: readonly string[], delay: number) => {
    const to = keys.map(keysOf).join(' ')
    const told = await word({ does: 'Press', to, of: () => forChosen(ask) })
    const reply = await ask('keys', { keys, delay })
    const came = [told, readActed(reply).adds ?? null].filter((said) => said !== null).join(' ')
    return { pressed: readPressed(reply), came: came === '' ? null : came }
  }
}
