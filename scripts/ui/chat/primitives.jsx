//! The chat's line glyphs, disclosures and short text motion.
import React from 'react'
import { Glyph } from '../shared/button'

const paths = {
  list: 'M3 4.5h1m2.5 0H13M3 8h1m2.5 0H13M3 11.5h1m2.5 0H13',
  plus: 'M8 3.5v9M3.5 8h9',
  rise: 'M4.5 9.5L8 6l3.5 3.5',
  chart: 'M4 12.5v-3M8 12.5v-8M12 12.5v-5.5',
  clock: 'M8 2.5a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11zM8 5v3l2 1.5',
  send: 'm5 12 7-7 7 7M12 19V5',
  stop: 'M7 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z',
  right: 'M6 4l4 4-4 4',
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
}

export function Icon({ name, className = '', grid = 16 }) {
  return <Glyph grid={grid} path={paths[name]} className={className} />
}

export function Action({ label, icon, run }) {
  return <button className="act" type="button" onClick={run}>
    {icon && <Icon name={icon} />}{label}
  </button>
}
