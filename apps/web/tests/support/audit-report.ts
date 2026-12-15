/**
 * The design audit's report: the facts of every scene counted into a list of work (how many
 * font pairs, corners, off-grid spaces, colours off the tokens, looks per control role, slipped
 * edges, curves and durations, layout properties moved), and the board, a page that puts each
 * scene's pictures at every variant side by side.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import type { Fact } from './audit-facts.ts'

export interface Seen {
  readonly scene: string
  readonly variant: string
  readonly facts: Readonly<Record<string, readonly Fact[]>>
}

type Tally = Map<string, { count: number; at: Set<string> }>

function tally(seen: readonly Seen[], kind: string, keep: (k: string) => boolean): Tally {
  const out: Tally = new Map()
  for (const one of seen)
    for (const fact of one.facts[kind] ?? []) {
      if (!keep(fact.k)) continue
      const entry = out.get(fact.k) ?? { count: 0, at: new Set<string>() }
      entry.count += 1
      if (entry.at.size < 3) entry.at.add(`${one.scene} @${one.variant}: ${fact.at}`)
      out.set(fact.k, entry)
    }
  return out
}

function section(title: string, counted: Tally, limit = 20): string {
  const rows = [...counted.entries()].toSorted((a, b) => b[1].count - a[1].count).slice(0, limit)
  const lines = rows.map(([k, v]) => `| ${k} | ${v.count} | ${[...v.at].join('<br>')} |`)
  return [
    `## ${title} (${counted.size})`,
    '',
    '| What | Times | Where |',
    '|---|---|---|',
    ...lines,
    '',
  ].join('\n')
}

/** The control looks per role: a role with more than one look draws one control twice. */
function twins(seen: readonly Seen[]): string {
  const roles = new Map<string, Set<string>>()
  for (const [k] of tally(seen, 'controls', () => true)) {
    const [role, look] = k.split(': ')
    if (role === undefined || look === undefined) continue
    roles.set(role, (roles.get(role) ?? new Set()).add(look))
  }
  const lines = [...roles.entries()].map(
    ([role, looks]) => `- **${role}** ${looks.size}: ${[...looks].join(' · ')}`,
  )
  return ['## Looks per control role', '', ...lines, ''].join('\n')
}

const all = (): boolean => true

export function writeReport(dir: string, seen: readonly Seen[]): string {
  const summary = [
    `| Font pairs | ${tally(seen, 'type', (k) => !k.startsWith('small')).size} |`,
    `| Text under 11px | ${tally(seen, 'type', (k) => k.startsWith('small')).size} |`,
    `| Corners | ${tally(seen, 'surfaces', (k) => k.startsWith('corner')).size} |`,
    `| Spaces | ${tally(seen, 'space', (k) => !k.startsWith('off-grid')).size} |`,
    `| Spaces off the 2px grid | ${tally(seen, 'space', (k) => k.startsWith('off-grid')).size} |`,
    `| Colours off the tokens | ${tally(seen, 'surfaces', (k) => !k.startsWith('corner')).size} |`,
    `| Slipped left edges | ${tally(seen, 'edges', all).size} |`,
    `| Duration and curve pairs | ${tally(seen, 'motion', (k) => !k.startsWith('layout')).size} |`,
    `| Layout properties moved | ${tally(seen, 'motion', (k) => k.startsWith('layout')).size} |`,
  ]
  const md = [
    '# Web design audit',
    '',
    `${new Set(seen.map((one) => one.scene)).size} scenes, variants ${[...new Set(seen.map((one) => one.variant))].join(', ')}. Measured, not fixed: the list of work.`,
    '',
    '| What | Distinct |',
    '|---|---|',
    ...summary,
    '',
    twins(seen),
    section('Font pairs', tally(seen, 'type', all)),
    section(
      'Corners',
      tally(seen, 'surfaces', (k) => k.startsWith('corner')),
    ),
    section(
      'Colours off the tokens',
      tally(seen, 'surfaces', (k) => !k.startsWith('corner')),
    ),
    section(
      'Spaces off the grid',
      tally(seen, 'space', (k) => k.startsWith('off-grid')),
    ),
    section('Slipped left edges', tally(seen, 'edges', all)),
    section('Motion', tally(seen, 'motion', all)),
  ].join('\n')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'report.md'), md)
  return summary.join('\n')
}

const file = (name: string): string => name.replace(/\s+/g, '-')

const cell = (src: string): string => `<td><img src="${src}"></td>`

/** The board: each scene's pictures, one a variant, side by side. */
export function writeBoard(
  dir: string,
  scenes: readonly { name: string }[],
  variants: readonly string[],
): void {
  const rows = scenes.map((scene) => {
    const own = variants.map((v) => cell(`${file(scene.name)}-${v}.png`))
    return `<tr><th>${scene.name}</th>${own.join('')}</tr>`
  })
  const head = ['Scene', ...variants.map((v) => `Web ${v}`)].map((h) => `<th>${h}</th>`)
  const html = `<!doctype html><meta charset="utf-8"><title>Audit board</title>
<style>body{background:#111;color:#ddd;font:13px system-ui;margin:16px}table{border-collapse:collapse}
th,td{border:1px solid #333;padding:6px;vertical-align:top}img{width:420px;display:block}</style>
<table><tr>${head.join('')}</tr>${rows.join('\n')}</table>`
  writeFileSync(join(dir, 'board.html'), html)
}
