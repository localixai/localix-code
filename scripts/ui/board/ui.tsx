//! The board's small visual pieces use the frame's button and glyph vocabulary.
import React, { type ButtonHTMLAttributes } from 'react'
import { Glyph, IconButton } from '../shared/button'
import type { CustomStyle } from '../shared/style'
import { type Card, type IconName, hue, waiting } from './model'

const paths: Record<IconName, string> = {
  close: 'm3 3 6 6M9 3 3 9', check: 'm2.5 6.3 2.3 2.2L9.5 3.5', back: 'M4.5 3 2 5.5 4.5 8M2 5.5h5.5a2.5 2.5 0 0 1 0 5H6',
  fold: 'M7.5 3 4.5 6l3 3', open: 'M4.5 3l3 3-3 3', plus: 'M6 2v8M2 6h8',
  trash: 'M2.3 3.4h7.4M4.7 3.4V2.3h2.6v1.1M3.3 3.4l.5 6.3h4.4l.5-6.3M5 5.2v2.8M7 5.2v2.8',
  chevron: 'M3.5 4.8 6 7.2l2.5-2.4', play: 'M4 2.8v6.4L9.2 6z', filter: 'M2 3.5h8M3.5 6h5M5 8.5h2',
}

export function Icon({ name, size }: { name: IconName; size?: number | undefined }) {
  return <Glyph path={paths[name]} size={size} />
}
export function BoardButton({ icon, size, ...props }:
  { icon: IconName; size?: number; label: string } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <IconButton {...props}><Icon name={icon} size={size} /></IconButton>
}
export function Avatar({ name }: { name: string }) {
  // The avatar's colour reaches its sheet as a custom property.
  const style: CustomStyle = { '--h': hue(name) }
  return <span className="av" style={style}>{name === 'person' ? 'y' : name[0]}</span>
}
export function Owner({ card }: { card: Card }) {
  const past = waiting(card)
  if (past && !card.who) return null
  const name = card.who || 'agent'
  return <span className="who" title={past ? `Was ${name}'s` : `${name} has it`}>
    <Avatar name={name} />{past ? `was ${name}` : name}
  </span>
}
