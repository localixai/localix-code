/**
 * A form that is a set of questions (`question-steps.ts`), one a step. A question of one answer
 * moves on when it is picked; one of several waits for Next. Enter picks the marked answer of a
 * one-answer question when none is picked yet, then moves on, and Send on the last step. Back goes to the step before,
 * keeping what was answered. Escape, the close and Skip decline the whole form.
 */
import type { Answer, Ask, FieldValue } from '@localix-code/contracts'
import { useState } from 'react'

import { Button } from '../controls/button.tsx'
import { useHost } from '../host.tsx'
import type { QuestionStep } from '../lib/question-steps.ts'
import { answered, pickedOf, sendable } from '../lib/question-steps.ts'
import type { AskViewProps } from './ask-frame.tsx'
import { AskFrame } from './ask-frame.tsx'
import { ChoiceList, choiceKey } from './choice-list.tsx'
import { initialValues } from './form-fields.tsx'

type FormAsk = Extract<Ask, { kind: 'form' }>
type Values = Record<string, FieldValue>

/** A question's title, under the form's own message on the first step. */
function Title({ lead, title }: { readonly lead: string | null; readonly title: string }) {
  if (!lead) return <>{title}</>
  return (
    <>
      <span className="lx-ask-intro">{lead}</span>
      {title}
    </>
  )
}

/** The values with `value` picked in a step: the only one, or ticked on and off among several. */
function withPick(values: Values, step: QuestionStep, value: string): Values {
  const now = pickedOf(values, step.field.name)
  if (!step.many) return { ...values, [step.field.name]: value }
  const next = now.includes(value) ? now.filter((one) => one !== value) : [...now, value]
  return { ...values, [step.field.name]: next }
}

function useSteps(ask: FormAsk, steps: readonly QuestionStep[], send: (now: Values) => void) {
  const [at, setAt] = useState(0)
  const [values, setValues] = useState<Values>(() => initialValues(ask.fields))
  const [marked, setMarked] = useState(0)
  const go = (to: number, now: Values) => {
    if (to >= steps.length) return send(now)
    const field = steps[to]?.field
    const first = pickedOf(now, field?.name ?? '')[0]
    setAt(to)
    setMarked(Math.max(field?.choices.findIndex((one) => one.value === first) ?? 0, 0))
  }
  return { at, values, setValues, marked, setMarked, go }
}

/** The step's field for an answer of the person's own, bound to the values; null when none. */
function ownOf(
  step: QuestionStep,
  values: Values,
  setValues: (change: (now: Values) => Values) => void,
) {
  const own = step.own
  if (!own) return null
  const text = values[own.name]
  return {
    field: own,
    text: typeof text === 'string' ? text : '',
    set: (next: string) => setValues((now) => ({ ...now, [own.name]: next })),
  }
}

export function QuestionAsk(
  props: AskViewProps<FormAsk> & { readonly steps: readonly QuestionStep[] },
) {
  const { ask, session, place, steps } = props
  const host = useHost()
  const post = (answer: Answer) =>
    host.post({ type: 'answer', session: session.id, ask: ask.id, answer })
  const s = useSteps(ask, steps, (now) => post({ kind: 'form', values: sendable(now) }))
  const step = steps[s.at]
  if (!step) return null
  const { field } = step
  const last = s.at === steps.length - 1
  const pick = (value: string) => {
    const next = withPick(s.values, step, value)
    s.setValues(next)
    if (!step.many) s.go(s.at + 1, next)
  }
  const advance = () => {
    const choice = field.choices[s.marked]
    const keep = step.many || answered(step, s.values) || !choice
    const next = keep ? s.values : withPick(s.values, step, choice.value)
    s.setValues(next)
    s.go(s.at + 1, next)
  }
  const skip = () => post({ kind: 'decline' })
  const lead = ask.message.trim() !== field.title.trim() && s.at === 0 ? ask.message.trim() : ''
  return (
    <AskFrame
      place={{ ...place, at: place.at + s.at, of: place.of + steps.length - 1 }}
      label="asks"
      title={<Title lead={lead || null} title={field.title} />}
      onSubmit={advance}
      onRefuse={skip}
      refuseLabel="Skip"
      onKey={(key) => {
        const act = choiceKey(key, s.marked, field.choices.length)
        if (!act) return false
        if ('mark' in act) s.setMarked(act.mark)
        else pick(field.choices[act.pick]?.value ?? '')
        return true
      }}
      footer={
        <>
          {s.at > 0 ? (
            <Button look="quiet" onClick={() => s.go(s.at - 1, s.values)}>
              Back
            </Button>
          ) : null}
          <Button look="quiet" hint="esc" onClick={skip}>
            Skip
          </Button>
          <Button look="ink" hint="⏎" onClick={advance}>
            {last ? 'Send' : 'Next'}
          </Button>
        </>
      }
    >
      {field.description && field.description !== field.title ? (
        <p className="lx-ask-lead">{field.description}</p>
      ) : null}
      <ChoiceList
        key={field.name}
        field={field}
        many={step.many}
        picked={pickedOf(s.values, field.name)}
        marked={s.marked}
        setMarked={s.setMarked}
        pick={pick}
        own={ownOf(step, s.values, s.setValues)}
      />
    </AskFrame>
  )
}
