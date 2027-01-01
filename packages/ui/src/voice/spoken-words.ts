/**
 * What a whole utterance says to the window and not to the agent: yes or no to a question that stands, how to
 * go on in one of several steps, or one of the few things a window does itself. Only all of it counts: "yes" is an answer, "yes, but
 * first look at the other one" is a message. The words are English alone, but for those that stop the agent and those that mean
 * nothing by themselves, which are Russian too; anything else said is for the agent, which knows every language. Pure.
 */

export type SpokenCommand =
  | 'anew'
  | 'before'
  | 'list'
  | 'fold'
  | 'home'
  | 'insert'
  | 'copy'
  | 'rest'
  | 'end'
  | 'stop'

/** How a person goes on in a question: over to what comes next, back a step, or past all of it. */
export type SpokenStep = 'next' | 'back' | 'skip'

/** The words alone, as they are compared. */
export const bare = (text: string): string =>
  text
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}’' ]/gu, ' ')
    .replaceAll('’', "'")
    .replaceAll(/\s+/g, ' ')
    .trim()

/** What is only polite before a wish and behind it. */
const BEFORE =
  /^(?:(?:please|hey|ok|okay|so|now|can you|could you|would you|will you|i want you to|i need you to|i would like you to|i'd like you to|let's|help me) )+(?=.)/u
const BEHIND = /(?: (?:please|for me|now|thanks|thank you))+$/u

/** The words of a wish, less what is only polite. */
export const polite = (text: string): string => bare(text).replace(BEFORE, '').replace(BEHIND, '')

const PRESSED = /^(?:press|click|tap)(?: on)?(?: the)? (.+?)(?: button| link)?$/u

/** The names that may have been meant, the likeliest first: all that was said as it stands ("Buy now" is a button's own
 *  name), then less what is polite, and less "press the … button". */
export function namesIn(text: string): readonly string[] {
  const said = [bare(text), polite(text)]
  const all = [...said, ...said.map((words) => PRESSED.exec(words)?.[1] ?? '')]
  return [...new Set(all.filter((name) => name !== ''))]
}

const wordsOf = (line: string): ReadonlySet<string> => new Set(line.split('|'))

const YES = wordsOf(
  "yes|yeah|yep|yup|ok|okay|sure|allow|allow it|approve|go ahead|do it|yes please|yes do it|that's fine|sounds good",
)

const NO = wordsOf("no|nope|don't|don't do it|no don't|no thanks|deny|cancel|not now")

/** A yes for good, where a question has such an answer. */
const ALWAYS = wordsOf(
  "always|always allow|yes always|allow always|yes and don't ask again|don't ask again",
)

const STEPS: { readonly [S in SpokenStep]: ReadonlySet<string> } = {
  next: wordsOf("next|done|send|send it|continue|go on|ready|that's it|that's all|submit"),
  back: wordsOf('back|go back|previous'),
  skip: wordsOf('skip|skip it|skip this|cancel|never mind'),
}

const COMMANDS: { readonly [C in SpokenCommand]: ReadonlySet<string> } = {
  anew: wordsOf('new session|new chat|start over|start a new session|start a new chat'),
  before: wordsOf(
    'previous session|last session|go back to the previous session|previous chat|last chat',
  ),
  list: wordsOf('sessions|show sessions|show the sessions|list sessions|all sessions'),
  fold: wordsOf("close|fold|hide|minimize|that's all|thanks|thank you"),
  home: wordsOf('open localix code|open in localix code|open the big window|full window'),
  insert: wordsOf('insert|insert it|put it in|paste it|replace it'),
  copy: wordsOf('copy|copy it|copy that|copy the answer'),
  rest: wordsOf(
    "hold the call|put it on hold|stop listening|don't listen|mute|mute the microphone|microphone off|turn off the microphone",
  ),
  end: wordsOf('hang up|end the call|end call|goodbye|bye|bye bye'),
  stop: wordsOf('stop|cancel'),
}

/** What stops the agent, over a question too. */
const HALTS = ['stop', 'stop it', 'стоп', 'остановись', 'хватит', 'прекрати']

/** The same at work, where a "wait" can mean nothing but that. */
export const STOPS: readonly string[] = [...HALTS, 'wait', 'hold on', 'подожди', 'погоди', 'постой']

const LONGEST_FIRST = STOPS.toSorted((a, b) => b.length - a.length)

/** What is left of `said` after the words that stop at its beginning, once or over again; null, it does not begin so. */
function afterStop(said: string): string | null {
  const word = LONGEST_FIRST.find((stop) => said === stop || said.startsWith(`${stop} `))
  if (word === undefined) return null
  const rest = said.slice(word.length).trim()
  return afterStop(rest) ?? rest
}

/** What people say right before a command, or after it: no part of what is to be done. */
const INTERJECTIONS = wordsOf(
  'no|yes|yeah|oh|hey|ok|okay|please|well|so|um|uh|huh|mhm|hmm|hm|ah|thanks|good|great|nice|cool|' +
    'да|нет|ага|угу|ну|так|эм|э|ой|ах|хм|мм|окей|ок|ладно|хорошо|понятно|ясно|отлично|спасибо|пожалуйста',
)

const PAUSE = /[.,!?;:—–…-]/u

/** `text` from after the interjections it begins with; `parted`: with a pause between them and it, or with none of them. */
function begun(text: string): { readonly said: string; readonly parted: boolean } {
  const [all = '', word = '', gap = ''] = /^([\p{L}’']+)([^\p{L}\p{N}’']+)/u.exec(text) ?? []
  if (!INTERJECTIONS.has(bare(word))) return { said: text, parted: true }
  const next = begun(text.slice(all.length))
  const isLast = next.said.length === text.length - all.length
  return isLast ? { said: next.said, parted: PAUSE.test(gap) } : next
}

/** Nothing but such words: who listens says them too. */
export const isInterjection = (text: string): boolean =>
  bare(text)
    .split(' ')
    .every((word) => word === '' || INTERJECTIONS.has(word))

/** What is said after those it begins with. */
export const lessInterjections = (text: string): string => {
  const { said } = begun(text.trim())
  return isInterjection(said) ? '' : said
}

/** Said to a question: not an answer to it, but an end to the work it is asked for. */
export const isHalt = (text: string): boolean => isAmong(text, HALTS)

/** Said to an agent at work. "Stop, use the other file" stops it, and what comes after the pause is the next message; with no
 *  pause to part them ("stop the server") it stops too, and the message is all of it. Interjections may stand before the word;
 *  with no pause after them it is to be said by itself ("no stop signs" is no command). Null, it was no stop. */
export function stopIn(text: string): { readonly rest: string } | null {
  const { said, parted } = begun(text.trim())
  const rest = afterStop(bare(said))
  if (rest === null) return null
  if (isInterjection(rest)) return { rest: '' }
  const cut = /^[^.,!?;:—–…-]*[.,!?;:—–…-]+\s*/u.exec(said)?.[0] ?? ''
  if (afterStop(bare(cut)) === '') return { rest: said.slice(cut.length) }
  return parted ? { rest: said } : null
}

/** Nothing but a word that stops. */
export const isStop = (text: string): boolean => stopIn(text)?.rest === ''

/** Short answers as they are most often said: told to the computer ahead, it hears one word better. */
export const EXPECTED = {
  yesOrNo: ['yes', 'no'],
  always: ['always', 'always allow'],
  numbers: ['one', 'two', 'three', 'the second one'],
  steps: ['next', 'send', 'skip', 'back'],
} as const

/** Null, it is neither. */
export function answerIn(text: string): boolean | null {
  const said = bare(text)
  if (YES.has(said)) return true
  return NO.has(said) ? false : null
}

/** Whether it is one of `words`, said by itself. */
export const isAmong = (text: string, words: readonly string[]): boolean =>
  words.some((word) => bare(word) === bare(text))

export const isAlways = (text: string): boolean => ALWAYS.has(bare(text))

function among<K extends string>(
  sets: { readonly [Key in K]: ReadonlySet<string> },
  text: string,
): K | null {
  const said = bare(text)
  const all = Object.entries(sets) as [K, ReadonlySet<string>][]
  return all.find(([, words]) => words.has(said))?.[0] ?? null
}

/** Null, it is an answer, or nothing of the question's. */
export const stepIn = (text: string): SpokenStep | null => among(STEPS, text)

/** What is said so far may still become one of the window's own commands. */
export const isTowardCommand = (text: string): boolean => {
  const said = polite(text)
  return Object.values(COMMANDS).some((words) =>
    [...words].some((command) => command === said || command.startsWith(`${said} `)),
  )
}

/** Null, it is for the agent. */
export const commandIn = (text: string): SpokenCommand | null => among(COMMANDS, polite(text))
