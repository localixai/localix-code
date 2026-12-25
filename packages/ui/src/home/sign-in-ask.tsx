/**
 * What an agent asks while it signs in (ACP's elicitation tied to its `auth/login`): a page to
 * open, or values to give (a key, a code). The answer goes back with no chat (`answer` with
 * `session: null`); the ask leaves when the sign-in ends. Cancel stops the sign-in itself
 * (`agent.signin.cancel`), not only the question: a declined question would end it as a failure.
 */
import type { Answer, Ask, FieldValue, HarnessId } from '@localix-code/contracts'
import { useId, useState } from 'react'

import { Button } from '../controls/button.tsx'
import { complete, FIELDS, initialValues, withField } from '../dock/form-fields.tsx'
import { useHost } from '../host.tsx'
import { outsideLink } from '../lib/outside-link.ts'
import { sendable } from '../lib/question-steps.ts'
import { codeOf, siteOf } from './sign-in-read.ts'
import { SignInStep } from './sign-in-step.tsx'

type Values = Record<string, FieldValue>

function useReply(ask: Ask) {
  const host = useHost()
  return (answer: Answer) => host.post({ type: 'answer', session: null, ask: ask.id, answer })
}

/** Stops the sign-in that asks. */
function useCancel(id: HarnessId) {
  const host = useHost()
  return () => host.post({ type: 'agent.signin.cancel', id })
}

interface AskedProps<K extends Ask['kind']> {
  readonly id: HarnessId
  readonly ask: Extract<Ask, { kind: K }>
}

function LinkAsked({ id, ask }: AskedProps<'link'>) {
  const reply = useReply(ask)
  return (
    <SignInLink
      id={id}
      url={ask.url}
      message={ask.message}
      opened={false}
      open={() => reply({ kind: 'accept' })}
    />
  )
}

/** Whether the agent's words say no more than the step does: to sign in, in the browser. */
const saysOnlyWhere = (message: string): boolean =>
  message.trim() === '' ||
  /^(?:please )?(?:sign|log) ?in (?:to|with|on) [^.]{1,40} in (?:your|the) browser\.?$/iu.test(
    message.trim(),
  )

/** A page the agent asks to be opened, before the person went to it and while it waits for them:
 *  the same step, its code in the same place. */
export function SignInLink(props: {
  readonly id: HarnessId
  readonly url: string
  readonly message: string
  readonly opened: boolean
  readonly open?: () => void
}) {
  const { id, url, message, opened, open } = props
  const code = codeOf(message)
  return (
    <SignInStep
      url={outsideLink(url)}
      site={siteOf(url)}
      code={code}
      say={code === null && !saysOnlyWhere(message) ? message : null}
      opened={opened}
      {...(open ? { open } : {})}
      cancel={useCancel(id)}
    />
  )
}

function FormAsked({ id, ask }: AskedProps<'form'>) {
  const reply = useReply(ask)
  const cancel = useCancel(id)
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
        const fieldId = `${prefix}-${field.name}`
        return (
          <div key={field.name} className="lx-form-field">
            <label htmlFor={fieldId} className="lx-form-label">
              {field.title}
            </label>
            {field.description ? <p className="lx-form-hint">{field.description}</p> : null}
            <Field
              field={field}
              id={fieldId}
              value={values[field.name]}
              set={(value) => setValues((now) => withField(now, field.name, value))}
            />
          </div>
        )
      })}
      <div className="lx-agents-ask-actions">
        <Button look="quiet" onClick={cancel}>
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
const ASKED: {
  readonly [K in Ask['kind']]: (id: HarnessId, ask: Extract<Ask, { kind: K }>) => React.ReactNode
} = {
  link: (id, ask) => <LinkAsked id={id} ask={ask} />,
  form: (id, ask) => <FormAsked id={id} ask={ask} />,
  permission: () => null,
}

export function SignInAsk({ id, ask }: { readonly id: HarnessId; readonly ask: Ask }) {
  const draw = ASKED[ask.kind] as (id: HarnessId, ask: Ask) => React.ReactNode
  return draw(id, ask)
}
