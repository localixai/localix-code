/**
 * A document's tab in the session's row: its mark (a file's own picture, else its kind's glyph),
 * its name, its close button (a dot while its file holds text not saved), dragged along the row,
 * and its menu on a right click where the host gives its ways (`tab-menu.tsx`). A split tab
 * (`splits.ts`) names each of its panes, a hairline between two, the one in use in the text's
 * colour; zoomed, a quiet mark after it of how many panes are put by.
 */
import type { ReactNode } from 'react'

import { FileIcon } from '../controls/file-icon.tsx'
import { deviceIn, useKnownDevices } from '../device/device-list.ts'
import { glyphOf } from '../device/device-words.tsx'
import { useDevicesPort } from '../device/devices-port.ts'
import { Icon } from '../icons/icon.tsx'
import { FOCUS, ICON_BUTTON } from '../kit/classes.ts'
import { cn } from '../kit/cn.ts'
import { nameOf } from '../lib/paths.ts'
import type { DocDrag } from './doc-drag.tsx'
import { useTabDrag } from './doc-drag.tsx'
import type { Doc } from './docs.ts'
import { byKind, docKey, pathOf } from './docs.ts'
import { hostOf } from '../web/page-address.ts'
import { usePageWorking } from '../web/page-work.ts'
import type { TabSplit, TabWays } from './tab-menu.tsx'
import { TabMenu, useTabMenu } from './tab-menu.tsx'

/** A page's mark: the working mark in the glyph's place while an agent acts in it, as a chat
 *  that works is marked in the list; its glyph otherwise. */
function PageGlyph({ id }: { readonly id: string }) {
  if (!usePageWorking(id)) return <Icon name="globe" size={14} />
  return (
    // In the glyph's own 14px box, so the tab's name does not move.
    <span
      className="inline-grid size-3.5 flex-none place-items-center"
      role="img"
      aria-label="Agent working"
      title="Agent working"
    >
      <span className="lx-spinner" />
    </span>
  )
}

/** A device's mark, as the list of devices has it; a phone's until the list is known. */
function DeviceGlyph({ id }: { readonly id: string | null }) {
  const devices = useKnownDevices(useDevicesPort())
  const device = id === null ? null : deviceIn(devices, id)
  return glyphOf(device?.os ?? 'ios', 14)
}

/** A tab's mark (and a tile's on the shut side): a file's own by its type, as the Files tree draws it; the kind's for the rest. */
export function TabGlyph({ doc }: { readonly doc: Doc }) {
  return byKind<ReactNode>(doc, {
    file: (d) => <FileIcon path={d.path} size={14} />,
    diff: () => <Icon name="diff" size={14} />,
    terminal: () => <Icon name="terminal" size={14} />,
    compare: () => <Icon name="diff" size={14} />,
    image: () => <Icon name="image" size={14} />,
    board: () => <Icon name="board" size={14} />,
    page: (d) => <PageGlyph id={d.id} />,
    device: (d) => <DeviceGlyph id={d.id} />,
  })
}

export const labelOf = (doc: Doc, programs: ReadonlyMap<string, string>): string =>
  byKind(doc, {
    file: (d) => nameOf(d.path),
    diff: (d) => nameOf(d.path),
    terminal: (d) => programs.get(d.id) ?? 'Terminal',
    compare: (d) => d.title,
    image: (d) => d.title,
    board: () => 'Board',
    page: (d) => programs.get(d.id) ?? hostOf(d.url),
    device: (d) => d.id ?? 'Devices',
  })

/** A tab's close button: its cross, or a dot while its file holds typed text not saved. */
function CloseButton(props: {
  readonly label: string
  readonly typed: boolean
  readonly close: () => void
}) {
  const { label, typed } = props
  return (
    <button
      type="button"
      aria-label={typed ? `Close ${label}, not saved` : `Close ${label}`}
      onClick={props.close}
      className={cn(ICON_BUTTON.look, 'group/close size-5 [&_svg]:size-3')}
    >
      {typed ? (
        <>
          <span
            aria-hidden="true"
            className="size-2 rounded-full bg-current group-hover/close:hidden group-focus-visible/close:hidden"
          />
          <span className="hidden group-hover/close:flex group-focus-visible/close:flex">
            <Icon name="cross" />
          </span>
        </>
      ) : (
        <Icon name="cross" />
      )}
    </button>
  )
}

/** A pane of a split tab, as its tab names it. */
export interface TabPart {
  readonly key: string
  readonly doc: Doc
  readonly label: string
  readonly focused: boolean
  readonly show: () => void
}

/** A tab zoomed on one pane, in words: how many of its panes are put by. */
const zoomedWords = (hidden: number): string =>
  `Zoomed, ${hidden} ${hidden === 1 ? 'pane' : 'panes'} hidden`

/** The zoom's mark: the fill glyph and the count, named for assistive tools. */
function ZoomMark({ hidden }: { readonly hidden: number }) {
  return (
    <span
      role="img"
      aria-label={zoomedWords(hidden)}
      title={zoomedWords(hidden)}
      className="lx-tab-zoom"
    >
      <Icon name="fill" size={12} />
      <span>{hidden}</span>
    </span>
  )
}

/** A split tab's panes, each its own press; the one in use takes the menu's anchor. */
function Parts(props: {
  readonly parts: readonly TabPart[]
  readonly front: boolean
  readonly zoomed: boolean
  readonly anchor?: ((node: HTMLButtonElement | null) => void) | undefined
}) {
  const { parts, front } = props
  return parts.map((part, at) => (
    <span key={part.key} className="lx-tab-part">
      {at > 0 ? <span aria-hidden="true" className="lx-tab-cut" /> : null}
      <button
        ref={part.focused ? props.anchor : undefined}
        type="button"
        role="tab"
        aria-selected={front && part.focused}
        title={pathOf(part.doc) ?? part.label}
        onClick={part.show}
        data-aside={(front && !part.focused) || undefined}
        className={cn(FOCUS, 'lx-tab-part-name')}
      >
        <TabGlyph doc={part.doc} />
        <span className="truncate">{part.label}</span>
      </button>
      {props.zoomed && part.focused ? <ZoomMark hidden={parts.length - 1} /> : null}
    </span>
  ))
}

export function DocTab(props: {
  readonly doc: Doc
  readonly label: string
  readonly front: boolean
  /** A split tab's panes, in the order they lie; none for a tab of one document. */
  readonly parts?: readonly TabPart[] | undefined
  readonly zoomed?: boolean | undefined
  /** Its file holds typed text not saved: a dot, the cross where it is pointed at. */
  readonly typed: boolean
  readonly show: () => void
  readonly close: () => void
  readonly drag?: DocDrag | undefined
  /** The tab's menu, where the host gives its ways: the row's keys and how one is closed. */
  readonly menu?:
    | {
        readonly keys: readonly string[]
        readonly ways: TabWays
        readonly close: (key: string) => void
        readonly split?: TabSplit | undefined
      }
    | undefined
}) {
  const { doc, label, front, typed } = props
  const dragged = useTabDrag(props.drag, { key: docKey(doc), label, path: pathOf(doc) }, doc)
  const tabMenu = useTabMenu()
  const parts = props.parts
  const button = (ref?: (node: HTMLButtonElement | null) => void) =>
    parts !== undefined && parts.length > 1 ? (
      <Parts parts={parts} front={front} zoomed={props.zoomed === true} anchor={ref} />
    ) : (
      <button
        ref={ref}
        type="button"
        role="tab"
        aria-selected={front}
        aria-haspopup={props.menu ? 'menu' : undefined}
        title={pathOf(doc) ?? label}
        onClick={props.show}
        className={cn(FOCUS, 'lx-doc-tab-name')}
      >
        <TabGlyph doc={doc} />
        <span className="truncate">{label}</span>
      </button>
    )
  return (
    <div
      data-front={front || undefined}
      {...dragged.props}
      onContextMenu={(event) => {
        if (!props.menu) return
        event.preventDefault()
        // WebKit picks the word under a right press; the tab's name is no text to copy.
        globalThis.getSelection()?.removeAllRanges()
        tabMenu.open()
      }}
      className={cn(
        'relative',
        dragged.before && 'lx-drop-before',
        'lx-doc-tab',
        (parts === undefined || parts.length < 2) && 'max-w-[14rem]',
      )}
    >
      {props.menu ? (
        <TabMenu
          doc={doc}
          keys={props.menu.keys}
          ways={props.menu.ways}
          close={props.menu.close}
          split={props.menu.split}
          ask={tabMenu.ask}
          button={(ref) => button(ref)}
        />
      ) : (
        button()
      )}
      <CloseButton label={label} typed={typed} close={props.close} />
    </div>
  )
}
