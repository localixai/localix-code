//! Settings that the native host confirms after an optimistic change.
import React from 'react'
import { Localixd } from './localixd-section'
import type { Daemon, Post, Setting, SettingsFrame, UpdateRow } from './settings-types'

/** A choice's options: each its key and its words. */
type Choices = readonly (readonly [string, string])[]
/** A setting changed by the person, at once and then told to the window. */
type Change = (id: string, value: Setting) => void

const themes: Choices = [
  ['system', 'System'],
  ['light', 'Light'],
  ['dark', 'Dark'],
]
const levels: Choices = [
  ['off', 'Off'],
  ['low', 'Low'],
  ['standard', 'Standard'],
  ['high', 'High'],
]
const updates: Choices = [
  ['auto', 'Download Automatically'],
  ['manual', 'Only When I Check'],
]
const options: Choices = [
  ['left', 'Left Option'],
  ['right', 'Right Option'],
  ['both', 'Both'],
  ['off', 'Off'],
]
const access: Choices = [
  ['on', 'On'],
  ['off', 'Off'],
]
const ligatures: Choices = [
  ['on', 'On'],
  ['off', 'Off'],
]
const notices: Choices = [
  ['10s', 'After 10 Seconds'],
  ['30s', 'After 30 Seconds'],
  ['1m', 'After 1 Minute'],
  ['5m', 'After 5 Minutes'],
  ['off', 'Never'],
]
const fonts = (given: SettingsFrame['ui_fonts']): Choices =>
  (given ?? []).map(({ id, name }) => [id, name] as const)

function Reset({
  title,
  current,
  initial,
  label,
  onReset,
}: {
  title: string
  current: Setting | undefined
  initial: Setting | undefined
  label: string | undefined
  onReset: (value: Setting) => void
}) {
  const shown = initial != null && current !== initial
  return (
    <button
      type="button"
      className={`btn plain ico${shown ? '' : ' gone'}`}
      aria-label={`Reset ${title}`}
      title={shown ? `Reset to ${label}` : undefined}
      onClick={() => {
        if (initial != null) onReset(initial)
      }}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path d="M3.5 8a4.5 4.5 0 1 0 1.4-3.3M3.5 3v2.2h2.2" />
      </svg>
    </button>
  )
}

function Choice({
  frame,
  change,
  id,
  title,
  note,
  choices,
  hidden,
  disabled,
}: {
  frame: SettingsFrame | undefined
  change: Change
  id: string
  title: string
  note?: string
  choices: Choices
  hidden?: boolean
  disabled?: boolean
}) {
  const current = frame?.settings[id] ?? ''
  const initial = frame?.defaults[id]
  return (
    <div className="row" hidden={hidden}>
      <div className="l">
        <b>{title}</b>
        {note && <small>{note}</small>}
      </div>
      <Reset
        title={title}
        current={current}
        initial={initial}
        label={choices.find(([key]) => key === initial)?.[1]}
        onReset={(value) => change(id, value)}
      />
      <select
        id={id}
        aria-label={title}
        value={current}
        disabled={!frame || disabled}
        onChange={(event) => change(id, event.target.value)}
      >
        {choices.map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
    </div>
  )
}

function FontSize({ frame, change }: { frame: SettingsFrame | undefined; change: Change }) {
  const size = frame?.settings.font_size
  const initial = frame?.defaults.size
  const set = (value: number) => change('font_size', value)
  return (
    <div className="row">
      <div className="l">
        <b>Terminal font size</b>
      </div>
      <Reset
        title="Terminal font size"
        current={size}
        initial={initial}
        label={`${initial} pt`}
        onReset={(value) => change('font_size', value)}
      />
      <div className="step">
        <button
          aria-label="Smaller"
          disabled={!frame || size == null || size <= frame.sizes[0]}
          onClick={() => {
            if (size != null) set(size - 1)
          }}
        >
          −
        </button>
        <span>{size == null ? '' : `${size} pt`}</span>
        <button
          aria-label="Larger"
          disabled={!frame || size == null || size >= frame.sizes[1]}
          onClick={() => {
            if (size != null) set(size + 1)
          }}
        >
          +
        </button>
      </div>
    </div>
  )
}

function Update({ row, post }: { row: UpdateRow | undefined; post: Post }) {
  return (
    <>
      <div className="row">
        <div className="l">
          <b>{row?.title ?? 'Localix Code'}</b>
          <small className={row?.failed ? 'failed' : undefined} role="status">
            {row?.says}
          </small>
          {row?.localixd && (
            <small className={row.localixd_failed ? 'failed' : undefined}>{row.localixd}</small>
          )}
        </div>
        {row?.notes && (
          <button className="btn" onClick={() => post({ update: row.notes })}>
            Release Notes
          </button>
        )}
        {row?.button && (
          <button
            className={row.act === 'apply' ? 'btn go' : 'btn'}
            disabled={row.busy}
            onClick={() => post({ update: row.act })}
          >
            {row.button}
          </button>
        )}
      </div>
      {row?.progress != null && (
        <div
          id="u-bar"
          role="progressbar"
          aria-label="Download"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={row.progress}
        >
          <i style={{ width: `${row.progress}%` }} />
        </div>
      )}
    </>
  )
}

export function Preferences({
  frame,
  update,
  daemon,
  reduced,
  change,
  post,
}: {
  frame: SettingsFrame | undefined
  update: UpdateRow | undefined
  daemon: Daemon | undefined
  reduced: boolean
  change: Change
  post: Post
}) {
  const state = { frame, change }
  return (
    <>
      <h2>Appearance</h2>
      <div className="card" data-target="appearance">
        <Choice
          {...state}
          id="theme"
          title="Theme"
          note="Light, dark, or as the system is."
          choices={themes}
        />
        <Choice
          {...state}
          id="transparency"
          title="Window transparency"
          choices={levels}
          hidden={!frame?.glass}
          disabled={reduced}
          note={
            reduced
              ? 'Reduced by Accessibility settings (Display > Reduce transparency).'
              : 'How much of the desktop shows through the glass.'
          }
        />
        <Choice
          {...state}
          id="ui_font"
          title="Interface font"
          note="The tabs, the bar and these pages."
          choices={fonts(frame?.ui_fonts)}
        />
        <Choice
          {...state}
          id="code_font"
          title="Code font"
          note="Terminals; a font not installed falls back to the system's."
          choices={fonts(frame?.code_fonts)}
        />
        <FontSize {...state} />
        <div className="preview" aria-hidden="true">
          <span className="p">~/project</span> <span className="d">$</span>
          {' cargo test\nrunning 230 tests  '}
          <span className="p">ok</span>
          {'  0O 1lI {}[]=> ->'}
        </div>
      </div>
      <h2>Terminal</h2>
      <div className="card" data-target="terminal">
        <Choice
          {...state}
          id="option_meta"
          title="Option key as Meta"
          choices={options}
          note="Option and a key send Escape and the key, as shells and editors expect; an Option that is not Meta types its characters."
        />
        <Choice
          {...state}
          id="ligatures"
          title="Ligatures"
          choices={ligatures}
          note="Letters the code font joins, such as -> and !=, drawn joined."
        />
        <Choice
          {...state}
          id="command_notice"
          title="Finished commands"
          choices={notices}
          note="A command typed in a terminal you were not looking at says so when it ends, if it ran this long."
        />
      </div>
      <h2>Agents</h2>
      <div className="card" data-target="agents">
        <Choice
          {...state}
          id="agent_access"
          title="Agent access"
          choices={access}
          note="The agent in a chat works the window: opens pages, terminals and files beside the chat, and works the board. Off, no agent reaches the window."
        />
      </div>
      <Localixd daemon={daemon} post={post} />
      <h2>Updates</h2>
      <div className="card" data-target="updates">
        <Update row={update} post={post} />
        <Choice
          {...state}
          id="updates"
          title="New versions"
          choices={updates}
          note="An update is installed when you restart into it, never on its own."
        />
      </div>
    </>
  )
}
