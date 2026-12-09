/**
 * The chat's settings on the localixd panel: kept by localixd, so a change here is the same in
 * every client of it (the core's `setting`). Three switches, each a whole row; then the rules for
 * commit messages, typed on the panel itself in a field that keeps what is typed and sends it as
 * it is left.
 */
import type { SettingField, ViewState } from '@localix-code/contracts'
import { useEffect, useState } from 'react'

import { useHost } from '../host.tsx'
import { Group, SwitchRow } from './daemon-rows.tsx'

type Switch = Extract<SettingField, 'enterSends' | 'showThoughts' | 'implicitContext'>

const SWITCHES: ReadonlyArray<readonly [Switch, string]> = [
  ['enterSends', 'Enter Sends the Message'],
  ['showThoughts', 'Keep Thoughts Open'],
  ['implicitContext', 'Offer What’s Open as Context'],
]

export function ChatSettings(props: { readonly state: ViewState }) {
  const host = useHost()
  const { settings } = props.state
  return (
    <Group head="Chat">
      {SWITCHES.map(([field, name]) => (
        <SwitchRow
          key={field}
          name={name}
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
    <section className="lx-dgroup">
      <h2 className="lx-dgroup-head">Commit Messages</h2>
      <textarea
        className="lx-input"
        rows={3}
        value={draft}
        placeholder="Conventional Commits, in English"
        aria-label="Commit Message Rules"
        onChange={(event) => setDraft(event.target.value)}
        onBlur={(event) => keep(event.currentTarget.value)}
      />
      <p className="lx-dgroup-note">
        How the agent writes a commit message, in every client of this localixd. A project&apos;s
        own rules come first.
      </p>
    </section>
  )
}
