/**
 * The account's computers, the gallery a person switches and manages them from (TERM-121,
 * TERM-150): on desktop and tablet a calm responsive card gallery with live status tones, OS
 * glyphs, quick Switch and Settings actions, and Add Computer…; on a phone the hairline-divided
 * grouped list matching the phone's own settings. Any number of computers: a search field appears
 * once there are more than a handful, and nothing is cut.
 */
import { motion, useReducedMotion } from 'motion/react'
import { useState } from 'react'

import { Button, IconButton } from '../controls/button.tsx'
import { SearchField } from '../controls/fields.tsx'
import { Group, Row } from '../home/daemon-rows.tsx'
import { Icon } from '../icons/icon.tsx'
import type { IconName } from '../lib/icon-names.ts'
import { usePhoneWindow } from '../lib/screen.ts'
import { MOTION } from '../motion/transitions.ts'
import type { MachineRow } from './machine-rows.ts'
import { IN_USE, isOwn, matching, REACHED, rowLine } from './machine-rows.ts'

/** From how many computers the gallery offers its search field. */
const SEARCH_FROM = 7

/** Live metadata available for the currently connected computer. */
export interface ActiveMachineMeta {
  readonly projects: number
  readonly working: number
  readonly os: string | null
}

function glyphOf(row: MachineRow, activeOs: string | null): IconName {
  if (row.entry?.way === 'phone' || row.platform === 'android') return 'phone'
  const platform = row.platform ?? (IN_USE[row.status] ? activeOs : null)
  if (platform === 'linux') return 'server'
  return 'computer'
}

const OS_LABEL: Readonly<Record<string, string>> = {
  darwin: 'macOS',
  macos: 'macOS',
  linux: 'Linux',
  windows: 'Windows',
  win32: 'Windows',
  android: 'Android',
}

function cardMeta(row: MachineRow, activeMeta?: ActiveMachineMeta): string {
  const parts: string[] = []
  const platformKey = (row.platform ?? (IN_USE[row.status] ? activeMeta?.os : null))?.toLowerCase()
  const osName = platformKey ? OS_LABEL[platformKey] : undefined
  if (osName) parts.push(osName)
  if (IN_USE[row.status] && activeMeta) {
    if (activeMeta.projects > 0) {
      parts.push(`${activeMeta.projects} ${activeMeta.projects === 1 ? 'project' : 'projects'}`)
    }
    if (activeMeta.working > 0) parts.push(`${activeMeta.working} working`)
  } else if (row.said !== '') {
    parts.push(row.said)
  }
  return parts.join(' · ')
}

function MachineCard(props: {
  readonly row: MachineRow
  readonly index: number
  readonly open: (id: string) => void
  readonly pick?: ((id: string) => void) | undefined
  readonly activeMeta?: ActiveMachineMeta | undefined
  readonly still: boolean
}) {
  const { row, open, pick, activeMeta, still } = props
  const here = IN_USE[row.status]
  const offline = !REACHED[row.status]
  const meta = cardMeta(row, activeMeta)
  const glyph = glyphOf(row, activeMeta?.os ?? null)
  return (
    <motion.article
      className="lx-machine-card"
      data-here={here ? '' : undefined}
      data-offline={offline ? '' : undefined}
      initial={still ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={
        still ? { duration: 0 } : { ...MOTION.item, delay: Math.min(props.index * 0.03, 0.18) }
      }
    >
      <div className="lx-machine-card-head">
        <button type="button" className="lx-machine-card-open" onClick={() => open(row.id)}>
          <span className="lx-machine-card-glyph" aria-hidden="true">
            <Icon name={glyph} size={16} />
          </span>
          <span className="lx-machine-card-title">
            <span className="lx-setting-line" title={row.name}>
              {row.name}
            </span>
            {row.word ? <span className="sr-only">{row.word}</span> : null}
          </span>
        </button>
        <IconButton
          icon="gear"
          size="sm"
          label={`Manage ${row.name}`}
          onClick={() => open(row.id)}
        />
      </div>
      <div className="lx-machine-card-status">
        <span className="lx-machine-dot" data-tone={row.tone} aria-hidden="true" />
        <span className="lx-machine-word">{row.word}</span>
      </div>
      {meta !== '' ? <p className="lx-machine-meta">{meta}</p> : null}
      <div className="lx-machine-card-foot">
        {row.canSwitch && pick ? (
          <Button look="ink" small onClick={() => pick(row.id)}>
            Switch
          </Button>
        ) : null}
        <Button look="quiet" small onClick={() => open(row.id)}>
          {here ? 'Manage' : offline ? 'Details' : 'Settings'}
        </Button>
      </div>
    </motion.article>
  )
}

function PhoneMachineList(props: {
  readonly shown: readonly MachineRow[]
  readonly open: (id: string) => void
  readonly add?: (() => void) | undefined
}) {
  const { shown, open, add } = props
  const groups = [
    { head: 'This device', rows: shown.filter(isOwn) },
    { head: 'Other computers', rows: shown.filter((row) => !isOwn(row)) },
  ].filter((group) => group.rows.length > 0)
  return (
    <>
      {groups.map((group, index) => (
        <Group key={group.head} {...(groups.length > 1 ? { head: group.head } : {})}>
          {group.rows.map((row) => {
            const phoneOwn = row.entry?.way === 'phone'
            const value = phoneOwn ? rowLine(row) : row.word
            const detail = phoneOwn ? undefined : row.said === '' ? undefined : row.said
            return (
              <Row
                key={row.id}
                name={row.name}
                value={value}
                {...(detail === undefined ? {} : { detail })}
                faint={!REACHED[row.status]}
                open={() => open(row.id)}
              />
            )
          })}
          {add && index === groups.length - 1 ? <Row name="Add Computer…" open={add} /> : null}
        </Group>
      ))}
    </>
  )
}

export function MachineIndex(props: {
  readonly rows: readonly MachineRow[]
  readonly open: (id: string) => void
  readonly pick?: ((id: string) => void) | undefined
  readonly add?: (() => void) | undefined
  readonly activeMeta?: ActiveMachineMeta | undefined
}) {
  const [query, setQuery] = useState('')
  const shown = matching(props.rows, query)
  const phone = usePhoneWindow()
  const still = useReducedMotion() ?? false
  const { add, open, pick, activeMeta } = props

  if (phone && shown.length > 0 && props.rows.length < SEARCH_FROM) {
    return <PhoneMachineList shown={shown} open={open} add={add} />
  }

  const onlineCount = props.rows.filter((row) => REACHED[row.status]).length
  const totalCount = props.rows.length
  const summary =
    totalCount === 0
      ? ''
      : `${totalCount} ${totalCount === 1 ? 'computer' : 'computers'} · ${onlineCount} online`

  return (
    <div className="lx-machine-gallery">
      {totalCount > 0 || add ? (
        <div className="lx-machine-bar">
          {totalCount >= SEARCH_FROM ? (
            <SearchField
              query={query}
              set={setQuery}
              label="Search computers"
              className="lx-machine-search"
            />
          ) : summary !== '' ? (
            <span className="lx-machine-summary">{summary}</span>
          ) : (
            <span />
          )}
          {add ? (
            <Button look="quiet" icon="plus" small onClick={add}>
              Add Computer…
            </Button>
          ) : null}
        </div>
      ) : null}
      {shown.length === 0 ? (
        <p className="lx-quiet lx-panel-empty">
          {query ? 'No Matching Computers' : 'No Computers'}
        </p>
      ) : (
        <div className="lx-machine-grid">
          {shown.map((row, index) => (
            <MachineCard
              key={row.id}
              row={row}
              index={index}
              open={open}
              pick={pick}
              activeMeta={activeMeta}
              still={still}
            />
          ))}
        </div>
      )}
    </div>
  )
}
