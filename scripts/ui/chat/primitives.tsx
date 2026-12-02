//! The chat's line glyphs, disclosures and short text motion.
import React from 'react'
import { Glyph } from '../shared/button'

const paths = {
  list: 'M3 4.5h1m2.5 0H13M3 8h1m2.5 0H13M3 11.5h1m2.5 0H13',
  plus: 'M8 3.5v9M3.5 8h9',
  rise: 'M4.5 9.5L8 6l3.5 3.5',
  chart: 'M4 12.5v-3M8 12.5v-8M12 12.5v-5.5',
  clock: 'M8 2.5a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11zM8 5v3l2 1.5',
  send: 'M8 13V3.5M4 7.5l4-4 4 4',
  queue: 'M8 10.5V3M5 6l3-3 3 3M4 13.5h8',
  merge: 'M4.5 2.5v3L8 9v4.5M11.5 2.5v3L8 9',
  stop: 'M5.5 5.5h5v5h-5z',
  right: 'M6 4l4 4-4 4',
  back: 'M12.5 8h-9M7 4.5L3.5 8 7 11.5',
  down: 'M4.5 6.5L8 10l3.5-3.5',
  check: 'M3.5 8.5l3 3 6-7',
  cross: 'M4.5 4.5l7 7M11.5 4.5l-7 7',
  file: 'M4 2.5h5l3 3v8H4zM9 2.5v3h3',
  folder: 'M2.5 4.5h4l1.5 1.5h5.5v6.5h-11z',
  slash: 'M4.5 2.5h7a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2zM9.5 5.5l-3 5',
  edit: 'M10.5 3l2.5 2.5-7 7H3.5V10z',
  run: 'M3 4.5l3.5 3.5L3 11.5M8 12h5',
  terminal: 'M4 3.5h8a1.5 1.5 0 0 1 1.5 1.5v6a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 11V5A1.5 1.5 0 0 1 4 3.5zM5 6l2 2-2 2m3.5 0h2',
  search: 'M7 3a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM10 10l3.5 3.5',
  star: 'M8 2.5l1.7 3.6 4 .5-2.9 2.8.7 4-3.5-1.9-3.5 1.9.7-4-2.9-2.8 4-.5z',
  web: 'M8 2.5a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11zM2.5 8h11M8 2.5c-2 2.5-2 8.5 0 11M8 2.5c2 2.5 2 8.5 0 11',
  tool: 'M10 3a3 3 0 0 0-2.8 4L3 11.2 4.8 13 9 8.8A3 3 0 0 0 13 6l-1.8 1.8-1.8-.4-.4-1.8z',
  warn: 'M8 2.8 14 13.2H2zM8 6.6v3M8 11.4v.1',
  plug: 'M6 2.5v3M10 2.5v3M4.5 5.5h7v2.5a3.5 3.5 0 0 1-7 0zM8 11.5v2',
  retry: 'M13 8a5 5 0 1 1-1.5-3.6M13 2.5v3h-3',
  shield: 'M8 2l5 2v4c0 3-2.2 5.2-5 6-2.8-.8-5-3-5-6V4z',
  shieldOff: 'M3 3l10 10M5 3.2L8 2l5 2v4c0 1-.3 2-.8 2.9M10.9 12.4c-.8.7-1.8 1.3-2.9 1.6-2.8-.8-5-3-5-6V5.3',
  sliders: 'M3 5h6M12 5h1M3 11h1M7 11h6M9.5 3.5v3M5.5 9.5v3',
  chat: 'M4.5 3h7A1.5 1.5 0 0 1 13 4.5v5a1.5 1.5 0 0 1-1.5 1.5h-4l-3 2.5V11A1.5 1.5 0 0 1 3 9.5v-5A1.5 1.5 0 0 1 4.5 3z',
  diff: 'M8 2.5v6M5 5.5h6M5 12.5h6',
  branch: 'M5 3v10M5 10.5c0-2.5 6-1.5 6-4M11 3.5a1.5 1.5 0 1 0 0 3a1.5 1.5 0 1 0 0-3z',
  commit: 'M8 5.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM2.5 8h3M10.5 8h3',
  at: 'M10.5 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0v1.2a1.75 1.75 0 0 0 3.5 0V8a6 6 0 1 0-2.4 4.8',
  eye: 'M1.5 8c1.6-2.9 3.8-4.5 6.5-4.5s4.9 1.6 6.5 4.5c-1.6 2.9-3.8 4.5-6.5 4.5S3.1 10.9 1.5 8zM8 6a2 2 0 1 1 0 4 2 2 0 0 1 0-4z',
  eyeOff: 'M3 3l10 10M6.4 3.8A6 6 0 0 1 8 3.5c2.7 0 4.9 1.6 6.5 4.5-.5.9-1 1.6-1.6 2.3M10.9 11.7A6.5 6.5 0 0 1 8 12.5c-2.7 0-4.9-1.6-6.5-4.5.6-1.1 1.3-2 2.1-2.7',
}

/** The name of one of the chat's line glyphs. */
export type IconName = keyof typeof paths

const isIcon = (name: string | undefined): name is IconName => name !== undefined && Object.hasOwn(paths, name)

/** A line glyph by its name; a name the chat draws no glyph for is an empty glyph. */
export function Icon({ name, className = '', grid = 16 }: {
  name: string | undefined; className?: string | undefined; grid?: number
}) {
  return <Glyph grid={grid} path={isIcon(name) ? paths[name] : undefined} className={className} />
}

interface ActionProps {
  readonly label: string
  readonly icon?: string | undefined
  readonly run: () => unknown
}

/** A push button with words, the frame's `.btn`: Retry, Reconnect, Install. */
export function Action({ label, icon, run }: ActionProps) {
  return <button className="btn act" type="button" onClick={run}>
    {icon && <Icon name={icon} />}{label}
  </button>
}
