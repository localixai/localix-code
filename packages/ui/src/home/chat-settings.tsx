/**
 * The chat's settings on the localixd panel: kept by localixd, so a change here is the same in
 * every client of it (the core's `setting`). Three switches, each a whole row with what it does
 * (on a touch screen two: its keyboard's Return always breaks a line, `entersSend`); then the rules for
 * commit messages, typed on the panel itself in a field that keeps what is typed and sends it as
 * it is left.
 */
import type { SettingField, ViewState } from '@localix-code/contracts'
import { useEffect, useState } from 'react'

import { useHost } from '../host.tsx'
import { touchFirst } from '../lib/caret.ts'
import { Group, SwitchRow } from './daemon-rows.tsx'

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
    'The file or web page in front, and what is selected in it, goes with a message unless you take it off.',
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

/** The rules for commit messages: one field, its words under it, sent as the field is left. */
export function CommitRules(props: { readonly text: string }) {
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
    <Group
      head="Commit Messages"
      note="How the agent writes a commit message, in every client of this localixd. A project’s own rules come first."
    >
      <div className="lx-dfield">
        <textarea
          className="lx-input"
          rows={3}
          value={draft}
          placeholder="Conventional Commits, in English"
          aria-label="Commit Message Rules"
          onChange={(event) => setDraft(event.target.value)}
          onBlur={(event) => keep(event.currentTarget.value)}
        />
      </div>
    </Group>
  )
}
