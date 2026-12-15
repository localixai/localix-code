/**
 * The layout primitives (docs/client-architecture.md, TERM-119): how parts are put together, on
 * the space tokens and nothing else, so a screen is built of these rather than of a flex rule of
 * its own. Each takes the room its container gives it and keeps what it holds inside it:
 *
 *   Stack   parts one under another, a token's space apart
 *   Inline  parts side by side on one line (or wrapping), centred on it
 *   Grid    as many equal columns as fit, each at least a column token wide
 *   Pane    the one owner of scrolling in a region: a head and a foot that stay put, a body that
 *           scrolls and never hands its scroll to the page
 *   Split   a side of a set width beside a main part that takes the rest, resizable by the
 *           shared splitter; under the room both need (40rem: 520px
 *           at the ui's 13px text), the side stands above the main
 *           part at the full width, a third of the height at most, and the splitter goes
 *
 * Sizes are named (`Space`, `Column`), never numbers of pixels: the sheet (`layout.css`) maps
 * each to its token.
 */
import type { CSSProperties, ReactNode } from 'react'

import { Splitter } from '../controls/splitter.tsx'
import type { SplitterProps } from '../controls/splitter.tsx'
import { cn } from '../kit/cn.ts'

/** A step of the space scale, `--lx-space-0` to `--lx-space-8`. */
export type Space = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8

/** The least width of a grid's column, `--lx-column-sm` to `--lx-column-lg`. */
export type Column = 'sm' | 'md' | 'lg'

interface Common {
  readonly children?: ReactNode
  readonly className?: string
  /** What it is to assistive tools, when it is a landmark or a list. */
  readonly label?: string
}

export interface StackProps extends Common {
  readonly gap?: Space
  /** How the parts stand across: stretched to its width (the default) or at their own. */
  readonly align?: 'stretch' | 'start' | 'center' | 'end'
}

export function Stack(props: StackProps) {
  return (
    <div
      className={cn('lx-stack', props.className)}
      data-gap={props.gap ?? 2}
      data-align={props.align ?? 'stretch'}
      aria-label={props.label}
    >
      {props.children}
    </div>
  )
}

export interface InlineProps extends Common {
  readonly gap?: Space
  /** Parts that do not fit go on the next line; otherwise the line keeps them and they shrink. */
  readonly wrap?: boolean
  /** How the parts spread along the line. */
  readonly justify?: 'start' | 'between' | 'end'
}

export function Inline(props: InlineProps) {
  return (
    <div
      className={cn('lx-inline', props.className)}
      data-gap={props.gap ?? 2}
      data-wrap={props.wrap === true ? 'on' : 'off'}
      data-justify={props.justify ?? 'start'}
      aria-label={props.label}
    >
      {props.children}
    </div>
  )
}

export interface GridProps extends Common {
  readonly gap?: Space
  readonly column?: Column
}

export function Grid(props: GridProps) {
  return (
    <div
      className={cn('lx-grid', props.className)}
      data-gap={props.gap ?? 4}
      data-column={props.column ?? 'md'}
      aria-label={props.label}
    >
      {props.children}
    </div>
  )
}

export interface PaneProps extends Common {
  /** What stays at its top while the body scrolls. */
  readonly head?: ReactNode
  /** What stays at its bottom. */
  readonly foot?: ReactNode
}

export function Pane(props: PaneProps) {
  return (
    <section className={cn('lx-pane', props.className)} aria-label={props.label}>
      {props.head === undefined ? null : <div className="lx-pane-head">{props.head}</div>}
      <div className="lx-pane-body">{props.children}</div>
      {props.foot === undefined ? null : <div className="lx-pane-foot">{props.foot}</div>}
    </section>
  )
}

export interface SplitProps {
  readonly side: ReactNode
  readonly main: ReactNode
  /** The side's width in pixels, as the person set it with the splitter. */
  readonly width: number
  /** The splitter on the side's edge; without it the side keeps its width. */
  readonly resize?: Omit<SplitterProps, 'value' | 'grows' | 'className'>
  readonly className?: string
}

/** The side's width, handed to the sheet as its custom property. */
const sideWidth = (width: number) => ({ '--lx-split-side': `${width}px` }) as CSSProperties

export function Split(props: SplitProps) {
  return (
    <div className={cn('lx-split', props.className)}>
      <div className="lx-split-body">
        <div className="lx-split-side" style={sideWidth(props.width)}>
          {props.side}
          {props.resize === undefined ? null : (
            <Splitter
              {...props.resize}
              value={props.width}
              grows="right"
              className="lx-split-edge"
            />
          )}
        </div>
        <div className="lx-split-main">{props.main}</div>
      </div>
    </div>
  )
}
