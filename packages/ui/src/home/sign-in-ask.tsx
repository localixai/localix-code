/**
 * What an agent asks while it signs in (ACP's elicitation tied to its `auth/login`), drawn under
 * its row in the agents panel: a page to open, or values to give (a key, a code). The answer goes
 * back with no chat (`answer` with `session: null`); the ask leaves when the sign-in ends.
 */
import type { Answer, Ask, FieldValue } from '@localix-code/contracts'
import { useId, useState } from 'react'

import { Button } from '../controls/button.tsx'
import { complete, FIELDS, initialValues } from '../dock/form-fields.tsx'
import { useHost } from '../host.tsx'
import { sendable } from '../lib/question-steps.ts'

type Values = Record<string, FieldValue>

function useReply(ask: Ask) {
  const host = useHost()
  return (answer: Answer) => host.post({ type: 'answer', session: null, ask: ask.id, answer })
}

function LinkAsked({ ask }: { readonly ask: Extract<Ask, { kind: 'link' }> }) {
  const reply = useReply(ask)
  return (
    <div className="lx-agents-ask">
      {ask.message ? <p className="lx-agents-ask-say">{ask.message}</p> : null}
      <p className="lx-ask-url">{ask.url}</p>
      <div className="lx-agents-ask-actions">
        <Button look="quiet" onClick={() => reply({ kind: 'decline' })}>
          Cancel
        </Button>
        <a
          className="lx-button lx-button-ink"
          href={ask.url}
          target="_blank"
          rel="noreferrer"
          data-lx-asked=""
          onClick={() => reply({ kind: 'accept' })}
        >
          <span className="lx-button-label">Open Sign-In Page</span>
        </a>
      </div>
    </div>
  )
}

function FormAsked({ ask }: { readonly ask: Extract<Ask, { kind: 'form' }> }) {
  const reply = useReply(ask)
  const prefix = useId()
  const [values, setValues] = useState<Values>(() => initialValues(ask.fields))
  const ready = complete(ask.fields, values)
  const send = () => (ready ? reply({ kind: 'form', values: sendable(values) }) : undefined)
  return (
    <form
      className="lx-agents-ask"
      onSubmit={(event) => {
        event.preventDefault()
        send()
      }}
    >
      {ask.message ? <p className="lx-agents-ask-say">{ask.message}</p> : null}
      {ask.fields.map((field) => {
        const Field = FIELDS[field.type]
        const id = `${prefix}-${field.name}`
        return (
          <div key={field.name} className="lx-form-field">
            <label htmlFor={id} className="lx-form-label">
              {field.title}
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
      <div className="lx-agents-ask-actions">
        <Button look="quiet" onClick={() => reply({ kind: 'decline' })}>
          Cancel
        </Button>
        <Button look="ink" disabled={!ready} onClick={send}>
          Continue
        </Button>
      </div>
    </form>
  )
}

/** Each kind drawn; a sign-in asks no permission, so that one draws nothing. */
const ASKED: { readonly [K in Ask['kind']]: (ask: Extract<Ask, { kind: K }>) => React.ReactNode } =
  {
    link: (ask) => <LinkAsked ask={ask} />,
    form: (ask) => <FormAsked ask={ask} />,
    permission: () => null,
  }

export function SignInAsk({ ask }: { readonly ask: Ask }) {
  const draw = ASKED[ask.kind] as (ask: Ask) => React.ReactNode
  return draw(ask)
}
