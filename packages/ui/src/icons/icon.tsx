/**
 * The chat's glyphs are the editor's own codicons (`@vscode/codicons`, its font bundled with the
 * page), so every button reads as the editor's does and takes the text's colour. Each name of
 * ours maps to the codicon the editor uses for the same thing. Decorative by default: the control
 * around it carries the name.
 */
import type { CSSProperties } from 'react'

import type { IconName } from '../lib/icon-names.ts'

/** A glyph the editor has none for, drawn in the same line on the same grid: Localix Wing's, the
 *  mark of its icon, a voice's wave, which begins a call, a telephone's handset, which lies down to end it, and a pause. One
 *  path each. */
const DRAWN = {
  call: 'M5.9 2.5H3.6a1.1 1.1 0 0 0-1.1 1.2 10.9 10.9 0 0 0 9.8 9.8 1.1 1.1 0 0 0 1.2-1.1v-2.3a1 1 0 0 0-.8-1l-1.9-.4a1 1 0 0 0-1 .3l-.8 1a8.6 8.6 0 0 1-3-3l1-.8a1 1 0 0 0 .3-1l-.4-1.9a1 1 0 0 0-1-.8z',
  pause: 'M5.5 3.5v9M10.5 3.5v9',
  wave: 'M2.4 7.6v.8M5.2 5.8v4.4M8 2.5v11M10.8 5.8v4.4M13.6 7.6v.8',
  wing: 'M14.5 6.7V4.5a2 2 0 0 0-2-2h-9a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2H6M7.7 8.6h4.8a2 2 0 0 1 2 2v2.9h-2.3a4.5 4.5 0 0 1-4.5-4.5z',
} as const

/** Ours → the codicon's name (`codicon-<name>`). */
const CODICONS: { readonly [N in Exclude<IconName, keyof typeof DRAWN>]: string } = {
  'arrow-down': 'arrow-down',
  'arrow-left': 'arrow-left',
  'arrow-right': 'arrow-right',
  'arrow-up': 'arrow-up',
  enter: 'newline',
  back: 'arrow-left',
  check: 'check',
  'chevron-down': 'chevron-down',
  'chevron-left': 'chevron-left',
  'chevron-right': 'chevron-right',
  copy: 'copy',
  cross: 'close',
  dots: 'ellipsis',
  download: 'download',
  edit: 'edit',
  file: 'file',
  folder: 'folder',
  globe: 'globe',
  image: 'file-media',
  list: 'list-unordered',
  menu: 'menu',
  person: 'account',
  updown: 'unfold',
  plus: 'add',
  read: 'book',
  retry: 'refresh',
  run: 'terminal-cmd',
  search: 'search',
  shield: 'shield',
  slash: 'symbol-keyword',
  sparkle: 'sparkle',
  split: 'split-horizontal',
  fill: 'screen-full',
  stop: 'debug-stop',
  symbol: 'symbol-misc',
  terminal: 'terminal',
  think: 'lightbulb',
  tool: 'tools',
  trash: 'trash',
  pin: 'pin',
  pinned: 'pinned',
  warn: 'warning',
  info: 'info',
  move: 'arrow-right',
  link: 'link',
  open: 'link-external',
  compact: 'fold',
  sidebar: 'layout-sidebar-left',
  chat: 'comment-discussion',
  bell: 'bell',
  gear: 'settings-gear',
  doc: 'note',
  eye: 'eye',
  'eye-off': 'eye-closed',
  at: 'mention',
  undo: 'discard',
  insert: 'insert',
  diff: 'diff',
  code: 'code',
  minus: 'remove',
  sync: 'sync',
  publish: 'cloud-upload',
  'file-plus': 'new-file',
  'folder-plus': 'new-folder',
  history: 'history',
  clock: 'clockface',
  merge: 'merge',
  branch: 'git-branch',
  pulse: 'pulse',
  mic: 'mic',
  sound: 'unmute',
  silent: 'mute',
  server: 'server',
  phone: 'device-mobile',
  computer: 'device-desktop',
  board: 'project',
  wrap: 'word-wrap',
  camera: 'device-camera',
  'file-add': 'file-add',
  home: 'home',
  lock: 'lock',
  rotate: 'redo',
  recents: 'primitive-square',
  keyboard: 'keyboard',
  'stop-round': 'stop-circle',
  play: 'play',
}

export interface IconProps {
  readonly name: IconName
  /** Pixels; 14 by default, the chat's text glyph size. */
  readonly size?: number
  readonly className?: string
}

// A place may size every glyph in it at once (`--lx-glyph`, a phone's composer foot); else the
// glyph's own size.
function sizeOf(size: number): CSSProperties {
  const sized = `var(--lx-glyph, ${size}px)`
  return { fontSize: sized, width: sized, height: sized }
}

/** A codicon by its own name, for the glyphs of context (`ref-glyph.tsx`). */
export function Codicon({
  name,
  size = 14,
  className,
}: {
  readonly name: string
  readonly size?: number
  readonly className?: string | undefined
}) {
  const style = sizeOf(size)
  const own = className ? ` ${className}` : ''
  return (
    <span className={`lx-icon codicon codicon-${name}${own}`} style={style} aria-hidden="true" />
  )
}

export function Icon({ name, size = 14, className }: IconProps) {
  if (name in DRAWN) {
    const own = className ? ` ${className}` : ''
    return (
      <svg
        className={`lx-icon lx-icon-drawn${own}`}
        style={sizeOf(size)}
        viewBox="0 0 16 16"
        aria-hidden="true"
      >
        <path d={DRAWN[name as keyof typeof DRAWN]} />
      </svg>
    )
  }
  return (
    <Codicon name={CODICONS[name as keyof typeof CODICONS]} size={size} className={className} />
  )
}
