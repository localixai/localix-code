/**
 * The agent asks the person for values. A form that reads as a set of questions
 * (`question-steps.ts`) is drawn a step each (`question-ask.tsx`). Any other form is drawn whole:
 * a field per value with its title and description, Send once every required one has a value
 * (Enter). Escape, the close and Skip decline.
 */
import type { FieldValue } from '@localix-code/contracts'
import { useId, useMemo, useState } from 'react'

import { Button } from '../controls/button.tsx'
import { questionSteps, sendable } from '../lib/question-steps.ts'
import type { AskViewProps } from './ask-frame.tsx'
import { AskFrame, useAnswer } from './ask-frame.tsx'
import { complete, FIELDS, initialValues } from './form-fields.tsx'
import type { FormAsk, Values } from './question-ask.tsx'
import { QuestionAsk } from './question-ask.tsx'

function WholeForm(props: AskViewProps<FormAsk>) {
  const { ask, place } = props
  const answer = useAnswer(props)
  const send = (now: Values) => answer({ kind: 'form', values: sendable(now) })
  const skip = () => answer({ kind: 'decline' })
  const prefix = useId()
  const [values, setValues] = useState<Values>(() => initialValues(ask.fields))
  const ready = complete(ask.fields, values)
  return (
    <AskFrame
      place={place}
      label="asks"
      title={ask.message || 'A few values'}
      onSubmit={() => (ready ? send(values) : undefined)}
      onRefuse={skip}
      refuseLabel="Skip"
      footer={
        <>
          <Button look="quiet" hint="esc" onClick={skip}>
            Skip
          </Button>
          <Button look="ink" hint="⏎" disabled={!ready} onClick={() => send(values)}>
            Send
          </Button>
        </>
      }
    >
      <div className="lx-form">
        {ask.fields.map((field) => {
          const Field = FIELDS[field.type]
          const id = `${prefix}-${field.name}`
          return (
            <div key={field.name} className="lx-form-field">
              <label htmlFor={id} className="lx-form-label">
                {field.title}
                {field.required ? <span className="lx-form-required"> *</span> : null}
              </label>
              {field.description ? <p className="lx-form-hint">{field.description}</p> : null}
              <Field
                field={field}
                id={id}
                value={values[field.name]}
                set={(value: FieldValue) => setValues((now) => ({ ...now, [field.name]: value }))}
              />
            </div>
          )
        })}
      </div>
    </AskFrame>
  )
}

export function FormAskCard(props: AskViewProps<FormAsk>) {
  const steps = useMemo(() => questionSteps(props.ask.fields), [props.ask.fields])
  return steps ? <QuestionAsk {...props} steps={steps} /> : <WholeForm {...props} />
}
