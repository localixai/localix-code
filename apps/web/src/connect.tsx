/**
 * The connections' page. With daemons kept, the list is the page: each with its address and
 * project, the one in use marked, Open and Forget; Add opens the form under it. With none, the
 * form is the page: the command that opens localixd's loopback port to this page, then its
 * token and the project. What is typed is checked by the runtime (`parseSettings`).
 */
import type { Connection, NewConnection } from '@localix-code/runtime'
import { defaultName, parseSettings } from '@localix-code/runtime'
import {
  Button,
  cn,
  CopyCommand,
  Dialog,
  IconButton,
  SETTINGS_ROW,
  SettingsItemRow,
  SettingsSection,
} from '@localix-code/ui'
import type { FormEvent, ReactNode } from 'react'
import { useId, useState } from 'react'

export interface ConnectProps {
  readonly origin: string
  readonly all: readonly Connection[]
  readonly current: Connection | null
  readonly open: (id: string) => void
  readonly add: (given: NewConnection) => void
  readonly forget: (id: string) => void
}

const baseName = (path: string): string => path.split('/').filter(Boolean).at(-1) ?? path

/** A folder by its last two parts, the ones that tell projects apart; the whole path in its title. */
const shortPath = (path: string): string => {
  const parts = path.split('/').filter(Boolean)
  return parts.length > 3 ? `…/${parts.slice(-2).join('/')}` : path
}

/** A daemon's name: the one given, or its project's folder when the name is only the address. */
const shownName = (connection: Connection): string =>
  connection.name === defaultName(connection.port) ? baseName(connection.folder) : connection.name

/** A field with its label over it and, on the label's line, where its value comes from. */
function Field(props: {
  readonly label: string
  readonly aside?: ReactNode
  readonly value: string
  readonly set: (value: string) => void
  readonly placeholder: string
  readonly secret?: boolean
  readonly className?: string
}) {
  const id = useId()
  const { value, set, placeholder, secret = false } = props
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', props.className)}>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-sm text-foreground">
          {props.label}
        </label>
        {props.aside === undefined ? null : (
          <span className="truncate text-xs text-muted-foreground">{props.aside}</span>
        )}
      </div>
      <input
        id={id}
        className="lx-input w-full"
        value={value}
        type={secret ? 'password' : 'text'}
        spellCheck={false}
        autoComplete="off"
        placeholder={placeholder}
        onChange={(event) => set(event.target.value)}
      />
    </div>
  )
}

/** A kept daemon: its name, address and project; In use or Open; Forget. */
function Kept(props: {
  readonly connection: Connection
  readonly current: boolean
  readonly open: () => void
  readonly forget: () => void
}) {
  const { connection, current } = props
  const name = shownName(connection)
  const [asking, setAsking] = useState(false)
  return (
    <SettingsItemRow
      title={name}
      detail={
        <span title={connection.folder}>
          127.0.0.1:{connection.port} · {shortPath(connection.folder)}
        </span>
      }
    >
      {current ? (
        <span className="px-2 text-xs text-muted-foreground">In use</span>
      ) : (
        <Button look="quiet" onClick={props.open} aria-label={`Open ${name}`}>
          Open
        </Button>
      )}
      <IconButton icon="trash" label={`Forget ${name}`} onClick={() => setAsking(true)} />
      <Dialog
        open={asking}
        tone="danger"
        icon="trash"
        title={`Forget ${name}?`}
        detail="This page forgets how to reach it. Its chats stay with localixd."
        yes="Forget"
        onYes={() => {
          setAsking(false)
          props.forget()
        }}
        onClose={() => setAsking(false)}
      />
    </SettingsItemRow>
  )
}

function AddForm(props: {
  readonly origin: string
  readonly add: (given: NewConnection) => void
  /** Present when the form can be put away: there are daemons kept already. */
  readonly cancel?: () => void
}) {
  const [name, setName] = useState('')
  const [port, setPort] = useState('7787')
  const [token, setToken] = useState('')
  const [folder, setFolder] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const parsed = parseSettings({ port, token, folder })
    if (!parsed.ok) {
      setProblem(parsed.problem)
      return
    }
    props.add({ ...parsed.settings, name: name.trim() || defaultName(parsed.settings.port) })
  }
  return (
    <form onSubmit={submit} noValidate>
      <SettingsSection>
        <div className="flex flex-col gap-5 py-4">
          <div className="flex flex-col gap-1.5">
            <p className="m-0 text-sm text-foreground">Start localixd where your projects are</p>
            <CopyCommand
              command={`localixd serve --listen 127.0.0.1:${port || '7787'} --origin ${props.origin}`}
            />
          </div>
          <Field
            label="Token"
            aside={<code className="font-mono">~/.localixd/token</code>}
            value={token}
            set={setToken}
            placeholder="Paste the token localixd made"
            secret
          />
          <Field
            label="Project folder"
            value={folder}
            set={setFolder}
            placeholder="/Users/you/project"
          />
          <div className="grid grid-cols-[7rem_1fr] gap-3">
            <Field label="Port" value={port} set={setPort} placeholder="7787" />
            <Field
              label="Name"
              aside="Optional"
              value={name}
              set={setName}
              placeholder={folder.trim() ? baseName(folder.trim()) : 'my-project'}
            />
          </div>
        </div>
        <div className={cn(SETTINGS_ROW, 'flex items-center justify-end gap-2')}>
          {problem === null ? null : (
            <p role="alert" className="m-0 mr-auto text-[13px] text-destructive">
              {problem}
            </p>
          )}
          {props.cancel === undefined ? null : (
            <Button look="quiet" onClick={props.cancel}>
              Cancel
            </Button>
          )}
          <Button look="ink" submit>
            Connect
          </Button>
        </div>
      </SettingsSection>
    </form>
  )
}

export function Connect(props: ConnectProps) {
  const { all, current } = props
  const [adding, setAdding] = useState(false)
  const first = all.length === 0
  return (
    <div className="px-4 pt-6 pb-10 sm:px-6 lg:pt-12">
      <div className="mx-auto flex w-full max-w-[40rem] flex-col gap-6">
        <header className="flex items-center justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-1">
            <h1 className="m-0 text-xl font-semibold tracking-tight">
              {first ? 'Connect to localixd' : 'Connections'}
            </h1>
            <p className="m-0 text-sm text-pretty text-muted-foreground">
              {first
                ? 'Run localixd on this computer, then give this page its token.'
                : 'localixd on this computer that this page can open.'}
            </p>
          </div>
          {first || adding ? null : (
            <Button look="quiet" icon="plus" onClick={() => setAdding(true)}>
              Add
            </Button>
          )}
        </header>
        {first ? null : (
          <SettingsSection>
            {all.map((connection) => (
              <Kept
                key={connection.id}
                connection={connection}
                current={connection.id === current?.id}
                open={() => props.open(connection.id)}
                forget={() => props.forget(connection.id)}
              />
            ))}
          </SettingsSection>
        )}
        {first || adding ? (
          <AddForm
            origin={props.origin}
            add={(given) => {
              setAdding(false)
              props.add(given)
            }}
            {...(first ? {} : { cancel: () => setAdding(false) })}
          />
        ) : null}
      </div>
    </div>
  )
}
