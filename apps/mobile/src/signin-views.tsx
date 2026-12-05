/**
 * What one agent's sign-in sheet shows at each stage (`signin-stage.ts`), the same for every
 * agent: the ways it names to sign in (a search over them when it names many, as a key for each
 * provider does), what it asks on the way (a page to open, a key or a code to type, a secret one
 * hidden), the wait while the person finishes, signed in, or why it failed and Try again.
 */
import type { Ask, SignInMethod } from '@localix-code/contracts'
import { CircleCheck, LoaderCircle } from 'lucide-react'
import { useState } from 'react'

import { Answer, Details, firstUrl } from './signin-parts.tsx'
import type { Stage } from './signin-stage.ts'

/** What every stage's view needs. */
export interface Shown {
  readonly name: string
  readonly stage: Stage
  readonly lines: readonly string[]
  readonly ways: readonly SignInMethod[]
  readonly begin: (way: SignInMethod) => void
  readonly again: () => void
  /** A line typed into the sign-in program run on this phone; null when none runs. */
  readonly type: ((text: string) => Promise<void>) | null
  /** The person's answer to what the agent asks. */
  readonly reply: (ask: Ask, answer: 'accept' | 'decline', values?: Record<string, string>) => void
  readonly close: () => void
}

/** Past this many ways, the list is searched rather than read whole. */
const SEARCHED = 6

function Start(shown: Shown) {
  const [query, setQuery] = useState('')
  if (shown.ways.length === 0) {
    return (
      <p className="phone-signin-say">
        {shown.name} names no way to sign in from here. Sign in where it runs, then come back.
      </p>
    )
  }
  const needle = query.trim().toLowerCase()
  const ways = shown.ways.filter((way) => way.name.toLowerCase().includes(needle))
  return (
    <>
      <p className="phone-signin-say">Choose how to sign in.</p>
      {shown.ways.length > SEARCHED ? (
        <input
          className="phone-signin-search"
          type="search"
          placeholder="Search"
          aria-label="Search the ways to sign in"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      ) : null}
      <div className="phone-signin-ways" role="list">
        {ways.map((way) => (
          <button
            key={way.id}
            type="button"
            role="listitem"
            className="phone-signin-way"
            onClick={() => shown.begin(way)}
          >
            <span className="phone-signin-way-name">{way.name}</span>
            {way.description ? (
              <span className="phone-signin-way-say">{way.description}</span>
            ) : null}
          </button>
        ))}
        {ways.length === 0 ? <p className="phone-signin-say">Nothing matches</p> : null}
      </div>
    </>
  )
}

function LinkAsked({
  shown,
  ask,
}: {
  readonly shown: Shown
  readonly ask: Extract<Ask, { kind: 'link' }>
}) {
  return (
    <>
      <p className="phone-signin-say">{ask.message}</p>
      <a
        className="phone-primary"
        href={ask.url}
        data-lx-asked=""
        onClick={() => shown.reply(ask, 'accept')}
      >
        Open sign-in page
      </a>
      <button
        type="button"
        className="phone-quiet-link"
        onClick={() => shown.reply(ask, 'decline')}
      >
        Cancel
      </button>
    </>
  )
}

function FormAsked({
  shown,
  ask,
}: {
  readonly shown: Shown
  readonly ask: Extract<Ask, { kind: 'form' }>
}) {
  const [values, setValues] = useState<Record<string, string>>({})
  const ready = ask.fields.every((field) => !field.required || (values[field.name] ?? '') !== '')
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (ready) shown.reply(ask, 'accept', values)
      }}
    >
      <p className="phone-signin-say">{ask.message}</p>
      {ask.fields.map((field) => (
        <label key={field.name} className="flex flex-col gap-1">
          <span className="phone-signin-title">{field.title}</span>
          <input
            className="phone-signin-search"
            type={field.secret ? 'password' : 'text'}
            autoComplete="off"
            required={field.required}
            value={values[field.name] ?? ''}
            onChange={(event) => setValues({ ...values, [field.name]: event.target.value })}
          />
          {field.description ? (
            <span className="phone-signin-way-say">{field.description}</span>
          ) : null}
        </label>
      ))}
      <button type="submit" className="phone-primary" disabled={!ready}>
        Continue
      </button>
      <button
        type="button"
        className="phone-quiet-link"
        onClick={() => shown.reply(ask, 'decline')}
      >
        Cancel
      </button>
    </form>
  )
}

/** What the agent asks, drawn by its kind; a permission is never asked by a sign-in. */
/** Each kind of question drawn; a sign-in never asks a permission, so that one only waits. */
const ASKED: {
  readonly [K in Ask['kind']]: (shown: Shown, ask: Extract<Ask, { kind: K }>) => React.ReactNode
} = {
  link: (shown, ask) => <LinkAsked shown={shown} ask={ask} />,
  form: (shown, ask) => <FormAsked shown={shown} ask={ask} />,
  permission: (shown) => <Waiting {...shown} />,
}

function Asking(shown: Shown) {
  if (!('ask' in shown.stage)) return <Waiting {...shown} />
  const ask = shown.stage.ask
  const draw = ASKED[ask.kind] as (shown: Shown, ask: Ask) => React.ReactNode
  return draw(shown, ask)
}

function Waiting(shown: Shown) {
  const [code, setCode] = useState(false)
  const url = firstUrl(shown.lines)
  return (
    <>
      <div className="phone-signin-wait" aria-live="polite">
        <LoaderCircle className="phone-spin size-5" aria-hidden />
        <div className="flex flex-col gap-1">
          <p className="phone-signin-title">Finish in your browser</p>
          <p className="phone-signin-say">Then come back: this sheet updates by itself.</p>
        </div>
      </div>
      {url ? (
        <a className="phone-quiet-link" href={url} data-lx-asked="">
          Open the sign-in page again
        </a>
      ) : null}
      {shown.type ? (
        code ? (
          <Answer send={shown.type} />
        ) : (
          <button type="button" className="phone-quiet-link" onClick={() => setCode(true)}>
            The page gave a code?
          </button>
        )
      ) : null}
      <Details lines={shown.lines} />
      <button type="button" className="phone-primary phone-secondary" onClick={shown.again}>
        Start over
      </button>
    </>
  )
}

function Done(shown: Shown) {
  return (
    <>
      <div className="phone-signin-wait">
        <CircleCheck className="size-6" aria-hidden />
        <p className="phone-signin-title">Signed in to {shown.name}</p>
      </div>
      <button type="button" className="phone-primary" onClick={shown.close}>
        Done
      </button>
    </>
  )
}

function Failed(shown: Shown) {
  return (
    <>
      <p className="phone-problem" role="alert">
        {'why' in shown.stage ? shown.stage.why : ''}
      </p>
      <Details lines={shown.lines} />
      <button type="button" className="phone-primary" onClick={shown.again}>
        Try again
      </button>
    </>
  )
}

/** Each stage's view, drawn as a component of its own: a stage may hold state (a field). */
export const VIEWS: { readonly [K in Stage['at']]: (shown: Shown) => React.ReactNode } = {
  start: Start,
  asking: Asking,
  waiting: Waiting,
  done: Done,
  failed: Failed,
}
