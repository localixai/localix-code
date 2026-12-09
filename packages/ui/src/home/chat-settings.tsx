/**
 * The chat's settings on the localixd panel: kept by localixd, so a change here is the same in
 * every client of it (the core's `setting`). Three switches, each a whole row; the rules for
 * commit messages as a row with their first words, opening a page with the field. The field
 * keeps what is typed and sends it as it is left.
 */
import type { SettingField, ViewState } from '@localix-code/contracts'
import { useEffect, useState } from 'react'

import { useHost } from '../host.tsx'
import { Group, Page, Row, SwitchRow } from './daemon-rows.tsx'

type Switch = Extract<SettingField, 'enterSends' | 'showThoughts' | 'implicitContext'>

const SWITCHES: ReadonlyArray<readonly [Switch, string]> = [
  ['enterSends', 'Enter Sends the Message'],
  ['showThoughts', 'Keep Thoughts Open'],
  ['implicitContext', 'Offer the Open File as Context'],
]

/** The rules as their row says them: the first line, or None. */
export function rulesSaid(text: string): string {
  const first = text.trim().split('\n')[0] ?? ''
  return first === '' ? 'None' : first
}

export function ChatSettings(props: { readonly state: ViewState; readonly showRules: () => void }) {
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
      <Row
        name="Commit Message Rules"
        value={rulesSaid(settings.commitInstructions)}
        open={props.showRules}
      />
    </Group>
  )
}

export function RulesPage(props: { readonly text: string; readonly back: () => void }) {
  const host = useHost()
  const [draft, setDraft] = useState(props.text)
  useEffect(() => setDraft(props.text), [props.text])
  const keep = () => {
    if (draft !== props.text) {
      host.post({ type: 'setting', field: 'commitInstructions', value: draft })
    }
  }
  return (
    <Page
      title="Commit Message Rules"
      back={() => {
        keep()
        props.back()
      }}
    >
      <p className="lx-dpage-said">
        How the agent writes a commit message, in every client of this localixd. A project's own
        rules come first.
      </p>
      <textarea
        className="lx-input lx-dpage-field"
        rows={6}
        value={draft}
        placeholder="Conventional Commits, in English"
        aria-label="Commit Message Rules"
        onChange={(event) => setDraft(event.target.value)}
        onBlur={keep}
      />
    </Page>
  )
}
