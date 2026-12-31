/**
 * What a question to the person says of the act it is about, beside the agent's own words: the control by what
 * they call it, so they see what is pressed whatever the agent says of it, and what is chosen there.
 */
import type { ProbeAct } from '@localix-code/hands'

import type { Of } from './app-asked.ts'
import { calledOf, forChosen, forMenuOf, isCommand, textOf } from './app-asked.ts'
import type { Args, Known, Read } from './app-known.ts'

/** What is set by a press, not pressed. */
const TURNED = new Set([
  'switch',
  'checkbox',
  'radio',
  'combobox',
  'slider',
  'spinbutton',
  'textbox',
])

/** An act as the person is told of it. */
export interface Fact {
  /** The word of the button that lets it, which the line begins with. */
  readonly does: string
  readonly to: string
  /** It is as long as somebody wrote it: the app is named before it, or it would stand where nobody has scrolled to. */
  readonly isLong?: true
  /** What is chosen there, which is to be the same as they answer. */
  readonly of?: () => Promise<Of>
}

/** Waits for the person's yes where the agent asks for it, and answers whether it did; a no is an error. */
export type Word = (fact: Fact) => Promise<boolean>

/** `readAs`: a control as it was read. */
export function factOf(
  { op, value = '', epoch }: ProbeAct,
  control: Read,
  readAs: (ref: string, epoch: string) => Read,
): Omit<Fact, 'of'> {
  const name = calledOf(control)
  if (op === 'drag') return { does: 'Drop', to: `${name} on ${calledOf(readAs(value, epoch))}` }
  if (op === 'select') return { does: 'Choose', to: `“${value}” in ${name}` }
  if (op === 'type') return { does: 'Change', to: `${name} to ${textOf(value)}` }
  return { does: TURNED.has(control.role) ? 'Change' : 'Press', to: name }
}

/** What a command is of: the control whose own menu it is in, or what is chosen; nothing for another control. */
export async function ofWhat(
  ask: (what: string, args: Args) => Promise<unknown>,
  { menu }: Known,
  control: Read,
): Promise<Of> {
  if (menu === null || !isCommand(control)) return { said: '', is: '' }
  return menu.by.op === 'context' ? forMenuOf(ask, menu.of) : forChosen(ask)
}
