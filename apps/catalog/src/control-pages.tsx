/**
 * The primitives a person presses, each on a page of its states (`?control=<name>`): the button
 * in each look and with what it may carry, the icon button, the switch alone and as a settings
 * row (in a settings section, no card, as Settings draws it), the segmented row, the text field
 * and the code cells under their column. Every one is the product's own;
 * presses change only the page's own state, so a state can be tried.
 */
import { Button, IconButton, Segmented } from '@localix-code/ui'
import {
  CodeCells,
  CodeShown,
  HoldButton,
  Key,
  PickField,
  SearchField,
  SettingsSection,
  Stepper,
  SwitchMark,
  SwitchRow,
} from '@localix-code/ui/catalog'
import { useState } from 'react'

import { Specimen, Specimens } from './specimen.tsx'

const none = () => undefined

/** The words an act says through its states, each press the next. */
const STEPS = ['Add', 'Adding…', 'Added'] as const

/** A button that says its next state on each press: its words roll into place. */
function Stepping() {
  const [at, setAt] = useState(0)
  return (
    <Button look="ink" onClick={() => setAt((at + 1) % STEPS.length)}>
      {STEPS[at] ?? 'Add'}
    </Button>
  )
}

export function Buttons() {
  return (
    <Specimens>
      <Specimen name="Looks: ink (a place's one primary act), quiet, danger">
        <div className="catalog-row">
          <Button look="ink">Allow</Button>
          <Button look="quiet">Cancel</Button>
          <Button look="danger">Remove</Button>
        </div>
      </Specimen>
      <Specimen name="With a glyph, a trail, a key hint">
        <div className="catalog-row">
          <Button icon="plus">New Chat</Button>
          <Button trail="chevron-right">Agents</Button>
          <Button look="ink" hint="↵">
            Send
          </Button>
        </div>
      </Specimen>
      <Specimen name="Small (a thin bar, a notice row)">
        <div className="catalog-row">
          <Button small look="ink">
            Restart
          </Button>
          <Button small>What’s New</Button>
        </div>
      </Specimen>
      <Specimen name="Off">
        <div className="catalog-row">
          <Button look="ink" disabled>
            Allow
          </Button>
          <Button disabled>Cancel</Button>
        </div>
      </Specimen>
      <Specimen name="Block (a screen's one action at its foot)">
        <div className="catalog-narrow">
          <Button look="ink" block>
            Try Again
          </Button>
        </div>
      </Specimen>
      <Specimen name="Words that change roll into place, every button (press it); pressed, it gives">
        <div className="catalog-row">
          <Stepping />
        </div>
      </Specimen>
      <Specimen name="Held to confirm (proposal for Remove and Delete): hold it, or let go early">
        <div className="catalog-row">
          <HoldButton done="Removed" confirm={none}>
            Hold to Remove
          </HoldButton>
          <HoldButton look="ink" done="Sent" confirm={none}>
            Hold to Send
          </HoldButton>
        </div>
      </Specimen>
      <Specimen name="Key hints">
        <div className="catalog-row">
          <Key hint="⌘K" />
          <Key hint="↵" />
          <Key hint="1" />
        </div>
      </Specimen>
    </Specimens>
  )
}

export function IconButtons() {
  return (
    <Specimens>
      <Specimen name="A secondary act: the glyph alone, its words its tooltip">
        <div className="catalog-row">
          <IconButton icon="plus" label="New Chat" onClick={none} />
          <IconButton icon="search" label="Search" onClick={none} />
          <IconButton icon="gear" label="Settings" onClick={none} />
          <IconButton icon="cross" label="Close" onClick={none} />
        </div>
      </Specimen>
      <Specimen name="Small">
        <div className="catalog-row">
          <IconButton icon="plus" label="New Chat" size="sm" onClick={none} />
          <IconButton icon="cross" label="Close" size="sm" onClick={none} />
        </div>
      </Specimen>
    </Specimens>
  )
}

export function Switches() {
  const [on, setOn] = useState(true)
  const [off, setOff] = useState(false)
  return (
    <Specimens>
      <Specimen name="The switch alone: on, off">
        <div className="catalog-row">
          <SwitchMark on />
          <SwitchMark on={false} />
        </div>
      </Specimen>
      <Specimen name="A settings row is the switch itself: press it">
        <div className="catalog-narrow">
          <SettingsSection>
            <SwitchRow name="Start at login" on={on} toggle={() => setOn(!on)} />
            <SwitchRow
              name="Ask before a terminal"
              detail="A device of your account asks before it opens one here."
              on={off}
              toggle={() => setOff(!off)}
            />
          </SettingsSection>
        </div>
      </Specimen>
    </Specimens>
  )
}

export function SegmentedRows() {
  const [tab, setTab] = useState<'sessions' | 'files' | 'git'>('sessions')
  const [theme, setTheme] = useState<'system' | 'light' | 'dark'>('system')
  return (
    <Specimens>
      <Specimen name="Tabs over panels">
        <Segmented
          label="Side"
          choices={[
            { value: 'sessions', label: 'Sessions' },
            { value: 'files', label: 'Files' },
            { value: 'git', label: 'Git', count: 4 },
          ]}
          value={tab}
          pick={setTab}
        />
      </Specimen>
      <Specimen name="Radios in a form, the row's width">
        <div className="catalog-narrow">
          <Segmented
            label="Appearance"
            role="radiogroup"
            stretch
            choices={[
              { value: 'system', label: 'System' },
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' },
            ]}
            value={theme}
            pick={setTheme}
          />
        </div>
      </Specimen>
    </Specimens>
  )
}

export function Fields() {
  const [name, setName] = useState('okak’s MacBook Pro')
  const [code, setCode] = useState('482')
  const [query, setQuery] = useState('')
  const [choice, setChoice] = useState('30s')
  const [size, setSize] = useState(13)
  return (
    <Specimens>
      <Specimen name="The text field: empty, filled, off">
        <div className="catalog-narrow catalog-column">
          <input className="lx-input" placeholder="Search sessions" aria-label="Empty" />
          <input
            className="lx-input"
            value={name}
            aria-label="Filled"
            onChange={(event) => setName(event.target.value)}
          />
          <input className="lx-input" value="localixd 0.8.0" aria-label="Off" disabled readOnly />
        </div>
      </Specimen>
      <Specimen name="The family side by side: a field, a search, a choice, a stepper">
        <div className="catalog-row">
          <input className="lx-input catalog-field" defaultValue="A field" aria-label="A field" />
          <SearchField query={query} set={setQuery} label="Search" className="catalog-field" />
          <PickField
            label="A choice"
            value={choice}
            choices={[
              ['10s', 'After 10 Seconds'],
              ['30s', 'After 30 Seconds'],
            ]}
            set={setChoice}
          />
          <Stepper
            label="A size"
            value={size}
            says={`${size} px`}
            least={9}
            most={24}
            set={setSize}
          />
        </div>
      </Specimen>
      <Specimen name="A field of several lines">
        <div className="catalog-narrow">
          <textarea className="lx-input" defaultValue={'A commit message\nover two lines'} />
        </div>
      </Specimen>
      <Specimen name="A code typed into cells (type here)">
        <div className="catalog-narrow">
          <CodeCells length={6} value={code} set={setCode} label="Code" />
        </div>
      </Specimen>
      <Specimen name="A code shown to check">
        <div className="catalog-narrow">
          <CodeShown code="048213" label="The code to check" />
        </div>
      </Specimen>
    </Specimens>
  )
}
