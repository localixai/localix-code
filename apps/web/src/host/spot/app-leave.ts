/**
 * The person's leave for a chat to use the apps of this Mac, before any program of its agent's. What they have said of the
 * chat is kept (`wing/mac-chats.ts`); of one they have said nothing of they are asked once, and their yes lets the very
 * call that waited go on. A no holds until they press the button under the chat's field.
 */
import { askHands, letMac, macSaid } from '@localix-code/ui'

import type { AppTool } from './app-programs.ts'

const ASKS =
  'Let this chat use the apps on this Mac?\nIt reads what they show and presses in them, until you turn Mac off under the field.'
const YES = 'Allow'
/** With what a program may take after it, within the minute in which clients give a call up. */
const WAITS_MS = 15_000

const REFUSED =
  'The person does not let this chat use the apps of their Mac. They turn it on with the Mac button under the field. ' +
  'Do without the apps, and do not reach them another way; where that cannot be, say so in a word and end.'
const WAITS =
  'The person has been asked whether this chat may use the apps of their Mac, and has not answered yet: nothing was done. Call again to wait for the answer.'

/** `ended`: what tells, later, whether the turn that asks now is over by then. */
export function withLeave(
  tool: AppTool,
  chat: string,
  ended: () => (() => boolean) | undefined,
): AppTool {
  return {
    ...tool,
    call: async (input) => {
      const said = macSaid(chat)
      if (said === true) return tool.call(input)
      if (said === false) return { text: REFUSED, isError: true }
      const isEnded = ended()
      const may = await askHands(chat, ASKS, YES, WAITS_MS)
      // The button under the field is an answer too.
      if (may === true || macSaid(chat) === true) {
        letMac(chat, true)
        return tool.call(input)
      }
      if (may === null) return { text: WAITS, isError: false }
      // A question that went with its turn was not answered.
      if (isEnded?.() !== true) letMac(chat, false)
      return { text: REFUSED, isError: true }
    },
  }
}
