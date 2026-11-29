/**
 * The agent asks the person for a few values: its message, one field per value with its title and
 * description, then Submit (once every required field has a value), Decline or Cancel.
 */
import type { Ask, SessionView } from '@localix-acp/contracts'
import { useId, useState } from 'react'

import { Button } from '../controls/button.tsx'
import { useHost } from '../host.tsx'
import { AskFrame } from './ask-frame.tsx'
import type { FieldValue } from './form-fields.tsx'
import { complete, FIELDS, initialValues } from './form-fields.tsx'

type FormAsk = Extract<Ask, { kind: 'form' }>

export function FormAskCard({
  ask,
  session,
}: {
  readonly ask: FormAsk
  readonly session: SessionView
}) {
  const host = useHost()
  const prefix = useId()
  const [values, setValues] = useState(() => initialValues(ask.fields))
  const reply = (kind: 'decline' | 'cancel') =>
    host.post({ type: 'answer', session: session.id, ask: ask.id, answer: { kind } })
  const submit = () =>
    host.post({
      type: 'answer',
      session: session.id,
      ask: ask.id,
      answer: { kind: 'form', values },
    })
  return (
    <AskFrame
      label="Question"
      title={ask.message}
      footer={
        <>
          <Button look="quiet" onClick={() => reply('cancel')}>
            Cancel
          </Button>
          <span className="lx-ask-spacer" />
          <Button look="quiet" onClick={() => reply('decline')}>
            Decline
          </Button>
          <Button look="ink" disabled={!complete(ask.fields, values)} onClick={submit}>
            Submit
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
