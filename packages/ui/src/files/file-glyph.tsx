/**
 * A file's or a folder's glyph from vscode-icons, by its name: what a FileIcon draws when the host
 * gives no icon theme, or the theme has none for the path.
 */
import type { IconifyIcon } from '@iconify/types'
import { memo } from 'react'
import { cn } from '../kit/cn.ts'
import { extensionOf } from './file-types.ts'
import {
  FILE_ICON,
  FOLDER_ICONS,
  ICON_BY_EXTENSION,
  ICON_BY_NAME,
  VITE_ICON,
} from './file-icon-data.ts'

/** The glyph for a file name: exact name, then `vite.config.*`, then extension, then a plain file. */
function iconForFile(name: string): IconifyIcon {
  const lower = name.toLowerCase()
  const byName = ICON_BY_NAME[lower]
  if (byName) return byName
  if (lower.startsWith('vite.config.')) return VITE_ICON
  if (lower.startsWith('.env.')) return ICON_BY_NAME['.env'] ?? FILE_ICON
  return ICON_BY_EXTENSION[extensionOf(lower)] ?? FILE_ICON
}

/**
 * A file or folder glyph from vscode-icons, drawn as inline SVG. The data is trusted build-time
 * SVG from the package, never user input.
 */
export const FileGlyph = memo(function FileGlyph({
  name,
  folder,
  open = false,
  size = 16,
  className,
}: {
  readonly name: string
  readonly folder?: boolean
  readonly open?: boolean
  readonly size?: number
  readonly className?: string
}) {
  const data = folder ? (open ? FOLDER_ICONS.open : FOLDER_ICONS.closed) : iconForFile(name)
  return (
    <svg
      className={cn('shrink-0', className)}
      width={size}
      height={size}
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`${data.left ?? 0} ${data.top ?? 0} ${data.width ?? 16} ${data.height ?? 16}`}
      aria-hidden="true"
      focusable="false"
      // oxlint-disable-next-line react/no-danger
      dangerouslySetInnerHTML={{ __html: data.body }}
    />
  )
})
