/**
 * The primitives that show or choose, each on a page of its states (`?control=<name>`): the menu
 * open by its trigger, the option list, a line to copy, progress and the skeleton, the fold, the
 * settings rows and their section, and a plan's limits. Every one is the product's own.
 */
import { planLimits } from '@localix-code/fixtures'
import { Button, CopyCommand, Menu } from '@localix-code/ui'
import {
  FactRow,
  Fold,
  OptionList,
  PlanGroup,
  ProgressBar,
  SettingsItemRow,
  SettingsNotice,
  SettingsRow,
  SettingsSection,
  SkeletonBar,
  SkeletonRows,
} from '@localix-code/ui/catalog'
import type { ListEntry } from '@localix-code/ui/catalog'
import { useState } from 'react'

import { Specimen, Specimens } from './specimen.tsx'

const none = () => undefined

const ENTRIES: readonly ListEntry[] = [
  { id: 'claude', label: 'Claude Code', detail: 'claude-opus', checked: true, group: 'Agents' },
  { id: 'codex', label: 'Codex', detail: 'gpt', group: 'Agents' },
  { id: 'antigravity-acp', label: 'Antigravity', disabled: true, group: 'Agents' },
  { id: 'rename', label: 'Rename…', group: 'This chat' },
  { id: 'remove', label: 'Remove', danger: true, group: 'This chat' },
]

export function Menus() {
  // Opened once as the page shows, as an ask from elsewhere opens it.
  const [ask] = useState(() => ({ asked: none }))
  return (
    <Specimens>
      <Specimen name="A menu open by its trigger: groups, a checked row, an off row, a danger row">
        <div className="catalog-menu-room">
          <Menu
            label="Agent"
            entries={ENTRIES}
            pick={none}
            openAsk={ask}
            trigger={(props) => <Button {...props}>Claude Code</Button>}
          />
        </div>
      </Specimen>
    </Specimens>
  )
}

export function Lists() {
  const [active, setActive] = useState(1)
  return (
    <Specimens>
      <Specimen name="The option list (a palette's, a picker's): the active row follows the keys">
        <div className="catalog-narrow catalog-card">
          <OptionList
            entries={ENTRIES}
            active={active}
            setActive={setActive}
            pick={setActive}
            role="listbox"
            label="Agents"
            idPrefix="catalog-list"
          />
        </div>
      </Specimen>
    </Specimens>
  )
}

export function Commands() {
  return (
    <Specimens>
      <Specimen name="A line to copy">
        <div className="catalog-narrow">
          <CopyCommand command="localixd devices approve 048213" label="Copy" />
        </div>
      </Specimen>
      <Specimen name="A line longer than its box scrolls sideways">
        <div className="catalog-narrow">
          <CopyCommand
            command="curl -fsSL https://dl.localix.ai/install.sh | sh -s -- --remote --enroll-key=lxe_2f9c1a7e4b"
            label="Copy"
          />
        </div>
      </Specimen>
    </Specimens>
  )
}

export function Progress() {
  return (
    <Specimens>
      <Specimen name="A share known, and one not known yet">
        <div className="catalog-narrow catalog-column">
          <ProgressBar share={0.42} label="Downloading" />
          <ProgressBar share={null} label="Starting" />
        </div>
      </Specimen>
      <Specimen name="The skeleton while a list loads">
        <div className="catalog-narrow catalog-column">
          <SkeletonBar width="60%" />
          <SkeletonRows count={3} />
        </div>
      </Specimen>
    </Specimens>
  )
}

export function Folds() {
  return (
    <Specimens>
      <Specimen name="Shut, open, and still (nothing to open)">
        <div className="catalog-narrow catalog-column">
          <Fold summary="Read 3 files">
            <p>src/app.tsx, src/main.tsx, README.md</p>
          </Fold>
          <Fold summary="Ran bun test" initialOpen>
            <p>2052 pass, 0 fail</p>
          </Fold>
          <Fold summary="Thought for 4s" still>
            <p />
          </Fold>
        </div>
      </Specimen>
    </Specimens>
  )
}

export function SettingsRows() {
  return (
    <Specimens>
      <Specimen name="A section of rows: a control, a fact, an item with its act, a notice">
        <div className="catalog-wide">
          <SettingsSection title="This Computer" description="localixd on this computer.">
            <SettingsRow label="Name" hint="Every device of your account shows it.">
              <input className="lx-input" defaultValue="okak’s MacBook Pro" aria-label="Name" />
            </SettingsRow>
            <FactRow name="Version" value="localixd 0.8.0" />
            <SettingsItemRow title="Localix Account" detail="rsaryev@yahoo.com">
              <Button small>Sign Out</Button>
            </SettingsItemRow>
            <SettingsNotice>Terminals are off for devices that never asked.</SettingsNotice>
          </SettingsSection>
        </div>
      </Specimen>
    </Specimens>
  )
}

/** The agents' names, as localixd lists them, for their plans' ids. */
const AGENT_NAMES: Readonly<Record<string, string>> = {
  claude: 'Claude Code',
  codex: 'Codex',
  opencode: 'OpenCode',
  'antigravity-acp': 'Antigravity',
}

export function Limits() {
  const now = Date.now()
  return (
    <Specimens>
      {planLimits(now)
        .filter((usage) => usage.windows.length > 0)
        .map((usage) => {
          const name = AGENT_NAMES[usage.harness] ?? usage.harness
          return (
            <Specimen key={usage.harness} name={`Plan limits · ${name}`}>
              <div className="catalog-narrow">
                <PlanGroup usage={usage} now={now} name={name} />
              </div>
            </Specimen>
          )
        })}
    </Specimens>
  )
}
