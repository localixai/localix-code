/**
 * The chat's glyphs are the editor's own codicons (`@vscode/codicons`, its font bundled with the
 * page), so every button reads as the editor's does and takes the text's colour. Each name of
 * ours maps to the codicon the editor uses for the same thing. Decorative by default: the control
 * around it carries the name.
 */
import type { CSSProperties } from 'react'

import type { IconName } from '../lib/icon-names.ts'

/** Ours → the codicon's name (`codicon-<name>`). */
const CODICONS: { readonly [N in IconName]: string } = {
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
  // A place may size every glyph in it at once (`--lx-glyph`, a phone's composer foot); else the
  // glyph's own size.
  const sized = `var(--lx-glyph, ${size}px)`
  const style: CSSProperties = { fontSize: sized, width: sized, height: sized }
  const own = className ? ` ${className}` : ''
  return (
    <span className={`lx-icon codicon codicon-${name}${own}`} style={style} aria-hidden="true" />
  )
}

export function Icon({ name, size = 14, className }: IconProps) {
  return <Codicon name={CODICONS[name]} size={size} className={className} />
}
