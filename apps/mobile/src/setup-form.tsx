/**
 * The phone's form for a server it reaches by a port and a token: on the first screen's step, on
 * a page of its own, or in a sheet over the chat to edit one. Its answer and buttons stand at the
 * foot, where they do not move a field under a finger.
 */
import { CopyCommand, Dialog } from '@localix-code/ui'
import { useState } from 'react'
import type { FormEvent, ReactNode } from 'react'

import { defaultName } from './connections.ts'
import { feel } from './haptics.ts'
import type { Typed } from './settings.ts'
import { parseSettings } from '@localix-code/runtime'

import type { NewConnection } from './connections.ts'
import type { Local } from './local.ts'
import type { AgentKey, LocalServer } from './local-wire.ts'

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
  /** The servers this phone may run, on the first screen of an app that can run them. */
  readonly local?: Local | null
  /** Makes a server on this phone with these agents; its id, while its install goes on. */
  readonly createLocal?: (agents: readonly AgentKey[]) => Promise<string>
  /** Connects to a server of this phone once it runs, and opens the chat. */
  readonly openLocal?: (server: LocalServer) => void
}

interface FieldProps {
  readonly name: keyof Typed
  readonly label: string
  readonly hint: string
  /** A command the hint names, shown as typed: one line that scrolls sideways, with Copy. */
  readonly command?: string
  readonly value: string
  readonly secret?: boolean
  readonly numeric?: boolean
  readonly change: (name: keyof Typed, value: string) => void
}

function Field({ name, label, hint, command, value, secret, numeric, change }: FieldProps) {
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
      {command === undefined ? null : <CopyCommand command={command} label="Copy the command" />}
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

/** How this server is shown; empty, its default name by the port. */
function NameField(props: {
  readonly value: string
  readonly port: string
  readonly change: (value: string) => void
}) {
  const { value, port, change } = props
  return (
    <label className="phone-field">
      <span className="phone-label">Name</span>
      <input
        className="lx-input"
        name="name"
        value={value}
        placeholder={defaultName(Number(port) || 7787)}
        autoCapitalize="off"
        autoCorrect="off"
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => change(event.target.value)}
      />
      <span className="phone-hint">How this server is shown</span>
    </label>
  )
}

/** The form; `stepped` when a step of the first screen holds it under its own title. */
/**
 * The form's answer and its buttons. On a page they stand together at the screen's foot, so an
 * answer grows up into the empty space and Connect stays under the finger; a sheet already grows
 * from the bottom, so there they stay in the form's flow.
 */
function Foot(props: { readonly inSheet: boolean; readonly children: ReactNode }) {
  const { inSheet, children } = props
  if (inSheet) return <>{children}</>
  return <div className="setup-actions mt-auto">{children}</div>
}

export function SetupForm(props: SetupProps & { readonly stepped?: boolean }) {
  const { typed, name: keptName, done, remove, cancel, inSheet = false, stepped = false } = props
  const [form, setForm] = useState<Typed>(typed)
  const [shownAs, setShownAs] = useState(keptName)
  const [said, setSaid] = useState<string | null>(null)
  const change = (name: keyof Typed, value: string): void => setForm({ ...form, [name]: value })
  const submit = (event: FormEvent): void => {
    event.preventDefault()
    const parsed = parseSettings(form)
    if (parsed.ok)
      done({ ...parsed.settings, name: shownAs.trim() || defaultName(parsed.settings.port) })
    else {
      setSaid(parsed.problem)
      feel('error')
    }
  }
  return (
    <form
      className={inSheet ? 'phone-setup phone-setup-sheet' : stepped ? 'setup-form' : 'phone-setup'}
      onSubmit={submit}
      noValidate
    >
      {inSheet || stepped ? null : <Heading />}
      <NameField value={shownAs} port={form.port} change={setShownAs} />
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
        hint="Printed once by this command, on the server:"
        command="localixd devices add phone --token"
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
      <Foot inSheet={inSheet}>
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
      </Foot>
      {remove === undefined ? null : <ForgetServer remove={remove} />}
    </form>
  )
}

/** Remove this server, asked first in the ui's dialog: the phone forgets how to reach it. */
function ForgetServer(props: { readonly remove: () => void }) {
  const [forgetting, setForgetting] = useState(false)
  return (
    <>
      <button
        type="button"
        className="lx-link-button phone-remove"
        onClick={() => setForgetting(true)}
      >
        Remove this server
      </button>
      <Dialog
        open={forgetting}
        tone="danger"
        icon="trash"
        title="Remove this server?"
        detail="This phone forgets how to reach it. Its chats stay on the server."
        yes="Remove"
        onYes={() => {
          setForgetting(false)
          props.remove()
        }}
        onClose={() => setForgetting(false)}
      />
    </>
  )
}
