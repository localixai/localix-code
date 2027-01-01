/**
 * The chat's settings on the localixd panel: kept by localixd, so a change here is the same in
 * every client of it (the core's `setting`). Three switches, each a whole row with what it does
 * (on a touch screen two: its keyboard's Return always breaks a line, `entersSend`); then the rules for
 * commit messages, typed on the panel itself in a field that keeps what is typed and sends it as
 * it is left. In a phone's window the rules are a row, as a phone's own settings keep a text: its
 * name, the rules' first line soft at its end (Default when there are none) and a chevron; a tap
 * opens the ui's one dialog with the field, Cancel and Save.
 */
import type { SettingField, ViewState } from '@localix-code/contracts'
import { useEffect, useRef, useState } from 'react'

import { Dialog } from '../controls/dialog.tsx'
import { useHost } from '../host.tsx'
import { touchFirst } from '../lib/caret.ts'
import { usePhoneWindow } from '../lib/screen.ts'
import { Group, Row, SwitchRow } from '../controls/setting-rows.tsx'

type Switch = Extract<SettingField, 'enterSends' | 'showThoughts' | 'implicitContext'>

/** Each switch: its name, and what it does under it. */
const SWITCHES: ReadonlyArray<readonly [Switch, string, string]> = [
  [
    'enterSends',
    'Enter sends the message',
    'Shift-Enter starts a new line. Off, Enter starts a new line and ⌘-Enter or Ctrl-Enter sends.',
  ],
  ['showThoughts', 'Keep thoughts open', 'An agent’s thinking stays unfolded in the chat.'],
  [
    'implicitContext',
    'Offer what’s open as context',
    'The file or page in front, with what is selected in it, goes with each message.',
  ],
]

export function ChatSettings(props: { readonly state: ViewState }) {
  const host = useHost()
  const { settings } = props.state
  const shown = touchFirst() ? SWITCHES.filter(([field]) => field !== 'enterSends') : SWITCHES
  return (
    <Group head="Chat">
      {shown.map(([field, name, detail]) => (
        <SwitchRow
          key={field}
          name={name}
          detail={detail}
          on={settings[field]}
          toggle={() => host.post({ type: 'setting', field, value: !settings[field] })}
        />
      ))}
    </Group>
  )
}

const RULES_NOTE =
  'How the agent writes commit messages on this computer. A project’s own rules come first.'
const RULES_HINT = 'Conventional Commits, in English'

/** The rules for commit messages: a field on the page, or a row that opens it on a phone. */
export function CommitRules(props: { readonly text: string }) {
  return usePhoneWindow() ? <CommitRulesRow text={props.text} /> : <CommitRulesField {...props} />
}

/** One field, its words under it, sent as the field is left. */
function CommitRulesField(props: { readonly text: string }) {
  const host = useHost()
  const [draft, setDraft] = useState(props.text)
  useEffect(() => setDraft(props.text), [props.text])
  // What the field holds as it is left, read from the field itself.
  const keep = (value: string) => {
    if (value !== props.text) {
      host.post({ type: 'setting', field: 'commitInstructions', value })
    }
  }
  return (
    <Group head="Commit Messages" note={RULES_NOTE}>
      <div className="lx-dfield">
        <textarea
          className="lx-input"
          rows={3}
          value={draft}
          placeholder={RULES_HINT}
          aria-label="Commit Message Rules"
          onChange={(event) => setDraft(event.target.value)}
          onBlur={(event) => keep(event.currentTarget.value)}
        />
      </div>
    </Group>
  )
}

/** A phone's row: the rules' first line at its end; a tap opens them in the dialog. */
function CommitRulesRow(props: { readonly text: string }) {
  const host = useHost()
  const [open, setOpen] = useState(false)
  const first = props.text.trim().split('\n', 1)[0] ?? ''
  const save = (value: string) => {
    if (value !== props.text) host.post({ type: 'setting', field: 'commitInstructions', value })
  }
  return (
    <Group>
      <Row
        name="Commit Messages"
        value={first === '' ? 'Default' : first}
        detail={RULES_NOTE}
        open={() => setOpen(true)}
      />
      <RulesEditor open={open} text={props.text} save={save} close={() => setOpen(false)} />
    </Group>
  )
}

/** The rules in the ui's one dialog: the field of several lines, Cancel and Save. */
function RulesEditor(props: {
  readonly open: boolean
  readonly text: string
  readonly save: (text: string) => void
  readonly close: () => void
}) {
  const { open, text } = props
  const [draft, setDraft] = useState(text)
  const field = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (!open) return
    setDraft(text)
    // The dialog, drawn inside this, gives the keys to its act first; the field takes them after.
    field.current?.focus({ preventScroll: true })
  }, [open, text])
  return (
    <Dialog
      open={open}
      tone="neutral"
      icon="edit"
      title="Commit Messages"
      detail={RULES_NOTE}
      yes="Save"
      body={
        <textarea
          ref={field}
          className="lx-input lx-dialog-field"
          rows={6}
          value={draft}
          placeholder={RULES_HINT}
          aria-label="Commit Message Rules"
          onChange={(event) => setDraft(event.target.value)}
        />
      }
      // What the field holds as Save is pressed, read from the field itself.
      onYes={() => {
        props.save((field.current?.value ?? draft).trim())
        props.close()
      }}
      onClose={props.close}
    />
  )
}
