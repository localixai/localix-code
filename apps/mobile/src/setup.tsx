/**
 * The phone's first screen: where localixd is (its loopback port), the token that names this
 * phone's device, and the folder new chats start in. What is typed is checked as it is sent
 * (`parseSettings`), kept on the phone, and handed to the page, which then shows the chat. Drawn
 * with the ui's own field and button looks, on its tokens.
 */
import { useState } from 'react'
import type { FormEvent } from 'react'

import type { NewConnection } from './connections.ts'
import { defaultName } from './connections.ts'
import type { Typed } from './settings.ts'
import { parseSettings } from './settings.ts'

export interface SetupProps {
  readonly typed: Typed
  /** The daemon's name as kept; empty for a new one. */
  readonly name: string
  readonly done: (connection: NewConnection) => void
  /** Forgets the daemon being edited; absent while adding one. */
  readonly remove?: (() => void) | undefined
  /** Back to the chat without a change; absent when there is no daemon to go back to. */
  readonly cancel?: (() => void) | undefined
  /** Drawn in a sheet over the chat: no mark or heading, and the sheet itself is the way back. */
  readonly inSheet?: boolean
}

interface FieldProps {
  readonly name: keyof Typed
  readonly label: string
  readonly hint: string
  readonly value: string
  readonly secret?: boolean
  readonly numeric?: boolean
  readonly change: (name: keyof Typed, value: string) => void
}

function Field({ name, label, hint, value, secret, numeric, change }: FieldProps) {
  return (
    <label className="phone-field">
      <span className="phone-label">{label}</span>
      <input
        className="lx-input"
        name={name}
        value={value}
        type={secret === true ? 'password' : 'text'}
        inputMode={numeric === true ? 'numeric' : 'text'}
        autoCapitalize="off"
        autoCorrect="off"
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => change(name, event.target.value)}
      />
      <span className="phone-hint">{hint}</span>
    </label>
  )
}

function Heading() {
  return (
    <>
      <img className="phone-mark" src="./logo.svg" alt="" width={56} height={56} />
      <h1 className="phone-title">Localix Code</h1>
      <p className="phone-lead">Connect to localixd running on this phone.</p>
    </>
  )
}

export function Setup(props: SetupProps) {
  const { typed, name: keptName, done, remove, cancel, inSheet = false } = props
  const [form, setForm] = useState<Typed>(typed)
  const [shownAs, setShownAs] = useState(keptName)
  const [said, setSaid] = useState<string | null>(null)
  const change = (name: keyof Typed, value: string): void => setForm({ ...form, [name]: value })
  const submit = (event: FormEvent): void => {
    event.preventDefault()
    const parsed = parseSettings(form)
    if (parsed.ok)
      done({ ...parsed.settings, name: shownAs.trim() || defaultName(parsed.settings.port) })
    else setSaid(parsed.problem)
  }
  return (
    <form
      className={inSheet ? 'phone-setup phone-setup-sheet' : 'phone-setup'}
      onSubmit={submit}
      noValidate
    >
      {inSheet ? null : <Heading />}
      <label className="phone-field">
        <span className="phone-label">Name</span>
        <input
          className="lx-input"
          name="name"
          value={shownAs}
          placeholder={defaultName(Number(form.port) || 7787)}
          autoCapitalize="off"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => setShownAs(event.target.value)}
        />
        <span className="phone-hint">How this server is shown</span>
      </label>
      <Field
        name="port"
        label="Port"
        hint="[listen] tcp in daemon.toml, 127.0.0.1:<port>"
        value={form.port}
        numeric
        change={change}
      />
      <Field
        name="token"
        label="Token"
        hint="Printed once by: localixd devices add phone --token"
        value={form.token}
        secret
        change={change}
      />
      <Field
        name="folder"
        label="Folder"
        hint="The project to open first, as the server sees it"
        value={form.folder}
        change={change}
      />
      {said === null ? null : (
        <p className="phone-problem" role="alert">
          {said}
        </p>
      )}
      <button type="submit" className="lx-button lx-button-theme phone-connect">
        {inSheet ? 'Save' : 'Connect'}
      </button>
      {cancel === undefined || inSheet ? null : (
        <button type="button" className="lx-button phone-connect" onClick={cancel}>
          Cancel
        </button>
      )}
      {remove === undefined ? null : (
        <button type="button" className="lx-link-button phone-remove" onClick={remove}>
          Remove this server
        </button>
      )}
    </form>
  )
}
