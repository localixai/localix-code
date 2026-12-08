/**
 * The phone's first screen. Where the app can run a server: the picture and one sentence, Set up
 * on this phone at the thumb, and a quiet way to a localixd that already runs on the phone; each
 * leads to a step of its own with a back arrow, and Android's Back steps back too (each step is
 * an entry of the page's history). Elsewhere, the form alone: where localixd is (its loopback
 * port), the token that names this phone's device, and the folder new chats start in. What is
 * typed is checked as it is sent (`parseSettings`), kept on the phone, and handed to the page,
 * which then shows the chat. Drawn with the ui's own field and button looks, on its tokens.
 */
import { Dialog, ProductPicture } from '@localix-code/ui'
import { ChevronLeft } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'

import type { NewConnection } from './connections.ts'
import { defaultName } from './connections.ts'
import type { Local } from './local.ts'
import { LocalNew } from './local-new.tsx'
import type { AgentKey, LocalServer } from './local-wire.ts'
import { oneOf } from './local-wire.ts'
import { InstallStep } from './setup-install.tsx'
import type { Typed } from './settings.ts'
import { parseSettings } from '@localix-code/runtime'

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

const STEPS = ['start', 'phone', 'form', 'install'] as const
type Step = (typeof STEPS)[number]

/** Which way the last move went, for the step's slide. */
type Way = 'on' | 'back'

/**
 * The first screen's steps, each an entry of the page's history so Back steps back; the install
 * is the last of them, which Back does not leave (its server goes on being set up).
 */
function useSteps(first: Step): {
  readonly step: Step
  readonly way: Way
  readonly go: (to: Step) => void
} {
  const [at, setAt] = useState<{ step: Step; way: Way }>({ step: first, way: 'on' })
  useEffect(() => {
    window.history.replaceState({ setup: first }, '')
    const popped = (event: PopStateEvent): void => {
      const step = oneOf(STEPS, (event.state as { setup?: unknown } | null)?.setup) ?? 'start'
      setAt((now) => (now.step === 'install' ? now : { step, way: 'back' }))
    }
    window.addEventListener('popstate', popped)
    return () => window.removeEventListener('popstate', popped)
  }, [first])
  const go = (to: Step): void => {
    window.history.pushState({ setup: to }, '')
    setAt({ step: to, way: 'on' })
  }
  return { ...at, go }
}

/** A step's top: the way back and its title. */
function StepHead({ title }: { readonly title: string }) {
  return (
    <header className="setup-head">
      <button
        type="button"
        className="setup-back"
        aria-label="Back"
        onClick={() => window.history.back()}
      >
        <ChevronLeft className="size-6" />
      </button>
      <h1 className="setup-head-title">{title}</h1>
    </header>
  )
}

function Start({ go }: { readonly go: (to: Step) => void }) {
  return (
    <>
      <div className="setup-top">
        <ProductPicture product="mobile" live className="setup-hero" />
        <h1 className="phone-title setup-title">Localix Code</h1>
        <p className="phone-lead">Claude Code, Codex and Localix CLI, on your phone.</p>
      </div>
      <div className="setup-actions">
        <button type="button" className="phone-primary" onClick={() => go('phone')}>
          Set up on this phone
        </button>
        <button type="button" className="setup-other" onClick={() => go('form')}>
          localixd already runs on this phone
        </button>
      </div>
    </>
  )
}

/** The first screen of an app that can run a server: this phone first, the form behind a tap. */
function FirstScreen(props: SetupProps & { readonly local: Local }) {
  const { local, createLocal, openLocal } = props
  // A server already here was being set up when the app last closed: its install goes on.
  const [setting, setSetting] = useState(() => local.snapshot().servers[0]?.id ?? null)
  const { step, way, go } = useSteps(setting === null ? 'start' : 'install')
  const create = async (agents: readonly AgentKey[]): Promise<void> => {
    if (createLocal === undefined) return
    setSetting(await createLocal(agents))
    go('install')
  }
  const shown: { readonly [S in Step]: () => ReactNode } = {
    start: () => <Start go={go} />,
    phone: () => (
      <>
        <StepHead title="On this phone" />
        <LocalNew local={local} base act="Set up" done={create} />
      </>
    ),
    form: () => (
      <>
        <StepHead title="localixd on this phone" />
        <SetupForm {...props} local={null} stepped />
      </>
    ),
    install: () =>
      setting === null ? null : (
        <InstallStep local={local} id={setting} ready={openLocal ?? (() => undefined)} />
      ),
  }
  return (
    <div className="phone-setup">
      <div key={step} className="setup-step" data-way={way}>
        {shown[step]()}
      </div>
    </div>
  )
}

export function Setup(props: SetupProps) {
  if (props.local && props.inSheet !== true) return <FirstScreen {...props} local={props.local} />
  return <SetupForm {...props} />
}

/** The form; `stepped` when a step of the first screen holds it under its own title. */
function SetupForm(props: SetupProps & { readonly stepped?: boolean }) {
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
    else setSaid(parsed.problem)
  }
  return (
    <form
      className={inSheet ? 'phone-setup phone-setup-sheet' : stepped ? 'setup-form' : 'phone-setup'}
      onSubmit={submit}
      noValidate
    >
      {inSheet || stepped ? null : <Heading />}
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
