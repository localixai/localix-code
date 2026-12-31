/**
 * A chat of Localix Code's that is in no app and asks (`spot-states.ts`): the list has it as one that waits, and the
 * machine gives it, with a story's own question, to the page that opens it.
 */
import { story } from '@localix-code/fixtures'

/** The stories whose question it asks; `named` is the long command's, in a chat named by all of its first message. */
export type Other = 'questions' | 'long-run-ask' | 'link-ask' | 'named'

/** A name as a chat gets it from its first message, 200 characters at most. */
const NAME =
  'Look at the logs of the last build and mend everything that fell, then run the tests again and send me a short report of what has changed in every package and whether the phone still draws'

type Chat = ReturnType<typeof story>['state']['open'][keyof ReturnType<
  typeof story
>['state']['open']]

export const OTHERS = {
  questions: {
    label: 'A chat that is in no app asks, with answers to choose from',
    told: null,
    other: 'questions',
  },
  runs: {
    label: 'A chat that is in no app asks for leave, with a long command',
    told: null,
    other: 'long-run-ask',
  },
  link: {
    label: 'A chat that is in no app asks what is answered in its window',
    told: null,
    other: 'link-ask',
  },
  named: {
    label: 'A chat named by a long message asks for leave',
    told: null,
    other: 'named',
  },
  works: { label: 'A chat that is in no app asks, beside others', other: 'long-run-ask' },
  open: { label: 'A chat that is in no app asks, over the open window', other: 'questions' },
} as const

export function otherOf(name: Other | undefined) {
  if (name === undefined) return null
  const isNamed = name === 'named'
  const [chat] = Object.values(story(isNamed ? 'long-run-ask' : name, Date.now()).state.open)
  if (chat === undefined) return null
  return { ...chat, id: 'other' as typeof chat.id, title: isNamed ? NAME : chat.title }
}

/** A chat as the list has it, last written in just now. */
export function rowOf<T extends string>(
  { id, title, cwd, harness }: Pick<Chat, 'id' | 'title' | 'cwd' | 'harness'>,
  turn: T,
) {
  const at = Date.now()
  return { id, title, cwd, harness, turn, updatedAt: at, orderAt: at, createdAt: at }
}

/** The list with that chat alone. */
export const listed = (chat: NonNullable<ReturnType<typeof otherOf>>) =>
  ({ op: 'sessions', rows: [rowOf(chat, 'waiting')], listing: 'complete' }) as const
