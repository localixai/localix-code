/**
 * What the chat is linked to in the app it is part of, at the head of the chat: a chip for each, as
 * a link in a message is drawn, that opens the thing in the app. A thing that could be linked and
 * is not is offered the same way, quieter. The app says what stands there; nothing here knows what
 * it is. It goes before the corner's actions (`ChatCorner`), on the same line. As many stand there
 * as have room for a name and a figure; the rest are a press away, in a menu.
 */
import type { RefObject } from 'react'
import { useLayoutEffect, useRef, useState } from 'react'

import { RefGlyph } from './composer/ref-glyph.tsx'
import { Menu } from './controls/menu.tsx'

export interface ChatLink {
  /** An address only the app reads. */
  readonly at: string
  readonly label: string
  /** A figure beside the name, and whether it is good or bad news. */
  readonly note?: string
  readonly tone?: 'up' | 'down'
  /** Said on hover. */
  readonly title?: string
  /** Not linked: a press asks the app to link it. */
  readonly offered?: boolean
}

/** The width a chip is given to be read in, and the menu's button, in root ems. */
const CHIP_REM = 12
const MORE_REM = 3

/** How many of `count` chips stand in a row this wide: all of them, or as many as leave the menu's
 *  button its place, and never none. */
export function chipsIn(rem: number, count: number): number {
  if (rem >= count * CHIP_REM) return count
  return Math.min(count, Math.max(1, Math.floor((rem - MORE_REM) / CHIP_REM)))
}

/** `chipsIn` the row as it is now. Laid out nowhere, the row has no width to be short of. */
function useChips(row: RefObject<HTMLElement | null>, count: number): number {
  const [shown, setShown] = useState(count)
  useLayoutEffect(() => {
    const node = row.current
    if (node === null) return undefined
    const root = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
    const read = () =>
      setShown(node.clientWidth > 0 ? chipsIn(node.clientWidth / root, count) : count)
    read()
    if (typeof ResizeObserver === 'undefined') return undefined
    const sizes = new ResizeObserver(read)
    sizes.observe(node)
    return () => sizes.disconnect()
  }, [row, count])
  return shown
}

function Note({ link }: { readonly link: ChatLink }) {
  if (!link.note) return null
  return (
    <span className="lx-chat-link-note" data-tone={link.tone}>
      {link.note}
    </span>
  )
}

interface ChatLinksProps {
  readonly links: readonly ChatLink[]
  readonly open: (link: ChatLink) => void
}

export function ChatLinks(props: ChatLinksProps) {
  return props.links.length === 0 ? null : <Row {...props} />
}

function Row({ links, open }: ChatLinksProps) {
  const row = useRef<HTMLElement>(null)
  const shown = useChips(row, links.length)
  const rest = links.slice(shown)
  return (
    <nav ref={row} className="lx-chat-links" aria-label="Linked to this chat">
      {links.slice(0, shown).map((link) => (
        <span key={link.at} className="lx-chip" data-offered={link.offered ? '' : undefined}>
          <button
            type="button"
            className="lx-chip-main"
            title={link.title ?? link.label}
            onClick={() => open(link)}
          >
            <RefGlyph glyph="view" size={13} path={null} />
            <span className="lx-chip-name">{link.label}</span>
            <Note link={link} />
          </button>
        </span>
      ))}
      {rest.length > 0 ? (
        <Menu
          label="More linked to this chat"
          fixed
          side="bottom"
          align="end"
          entries={rest.map((link) => ({
            id: link.at,
            label: link.label,
            detail: link.note ? <Note link={link} /> : undefined,
          }))}
          pick={({ id }) => {
            const link = rest.find(({ at }) => at === id)
            if (link) open(link)
          }}
          trigger={(trigger) => (
            <span className="lx-chip">
              <button
                type="button"
                className="lx-chip-main"
                aria-label={`${rest.length} more linked to this chat`}
                title={`${rest.length} more linked to this chat`}
                {...trigger}
              >
                +{rest.length}
              </button>
            </span>
          )}
        />
      ) : null}
    </nav>
  )
}
