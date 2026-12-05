/**
 * A file's or a folder's icon, by its name.
 *
 * Taken from Localix Remote's web client (`apps/web/src/entities/workspace-files/ui/file-icon.tsx`), so the phone has Remote's own
 * touch behaviour and look.
 */
import type { IconifyIcon } from '@iconify/types'
import { memo } from 'react'
import { cn } from '../../../shared/lib/utils.ts'
import { extensionOf } from '../lib/file-types.ts'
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
export const FileIcon = memo(function FileIcon({
  name,
  folder,
  open = false,
  className,
}: {
  name: string
  folder?: boolean
  open?: boolean
  className?: string
}) {
  const data = folder ? (open ? FOLDER_ICONS.open : FOLDER_ICONS.closed) : iconForFile(name)
  return (
    <svg
      className={cn('size-4 shrink-0', className)}
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`${data.left ?? 0} ${data.top ?? 0} ${data.width ?? 16} ${data.height ?? 16}`}
      aria-hidden="true"
      focusable="false"
      // oxlint-disable-next-line react/no-danger
      dangerouslySetInnerHTML={{ __html: data.body }}
    />
  )
})
