/**
 * An agent's question as a system notice shows it and takes its answer (docs/ui.md "Menus,
 * suggestions and notices"): the question and every choice in words, each choice a button where
 * the system has room for all of them, and Reply for an answer of the person's own. Several
 * questions, or several answers to one, are said and answered in the chat. The answer given is the
 * one the chat's own card would send (`dock/question-ask.tsx`).
 */
import type { Answer, Ask } from '@localix-code/contracts'

import type { QuestionStep } from '../lib/question-steps.ts'
import { questionSteps } from '../lib/question-steps.ts'

type FormAsk = Extract<Ask, { kind: 'form' }>

/** A choice by its place and its words: a system cuts a button's words, and two that begin alike
 *  are then told apart by the number, as the list above them has it. */
const numbered = (choice: { readonly label: string }, at: number): string =>
  `${at + 1}. ${choice.label}`

/** One choice of a question, a button on its notice. */
export interface NoticePick {
  readonly value: string
  readonly label: string
}

/** The most buttons a notice has on Android, Reply among them. */
const MOST_BUTTONS = 3

/** The one question a notice can take the answer of; null where the chat must. */
function single(steps: readonly QuestionStep[]): QuestionStep | null {
  const [step] = steps
  return step !== undefined && steps.length === 1 && !step.many ? step : null
}

function picksOf(step: QuestionStep | null): readonly NoticePick[] {
  if (step === null || step.field.choices.length > MOST_BUTTONS) return []
  return step.field.choices.map((choice, at) => ({
    value: choice.value,
    label: numbered(choice, at),
  }))
}

/** Whether a notice has a field for the person's own words: never for a secret. */
const takesWords = (step: QuestionStep | null, picks: number): boolean =>
  step !== null && step.own !== null && !step.own.secret && picks < MOST_BUTTONS

/** What a notice says of a question and how it is answered there. */
export function questionOffer(ask: FormAsk) {
  const steps = questionSteps(ask.fields) ?? []
  const [first] = steps
  const title = first?.field.title.trim() ?? ''
  const lead = ask.message.trim()
  const step = single(steps)
  const picks = picksOf(step)
  const more = steps.length - 1
  const body = [
    lead === title ? '' : lead,
    title,
    ...(first?.field.choices.map(numbered) ?? []),
    more > 0 ? `And ${more} more ${more === 1 ? 'question' : 'questions'}` : '',
  ]
    .filter((line) => line !== '')
    .join('\n')
  return {
    ask: `question\n${body}\n${step?.field.choices.map((choice) => choice.value).join('\n') ?? ''}`,
    body,
    picks,
    words: takesWords(step, picks.length),
  }
}

/** The answer `text` is to `ask`: the choice pressed, or the person's own words; null for none. */
export function questionAnswer(ask: FormAsk, by: 'pick' | 'reply', text: string): Answer | null {
  const step = single(questionSteps(ask.fields) ?? [])
  const given = text.trim()
  if (step === null || given === '') return null
  if (by === 'reply')
    return step.own === null ? null : { kind: 'form', values: { [step.own.name]: given } }
  const chosen = step.field.choices.find((choice) => choice.value === text)
  return chosen === undefined ? null : { kind: 'form', values: { [step.field.name]: chosen.value } }
}
