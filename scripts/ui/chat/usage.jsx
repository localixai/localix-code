//! The session's usage by Send: a 14 pt ring filled with the context in use, or, when the agent
//! gives no context figure, with the fullest plan window, its track then dashed so it reads as
//! the plan; `--ink-2`, `--orange` from 75%, `--red` from 90%. Its card opens on pointing or on
//! the keyboard's focus and stays after a click: the context, the last turn, this chat, the
//! plan's windows, and Compact Now when the agent offers `/compact`.
import React, { useEffect, useRef, useState } from 'react'
import { usePanel } from './panel'
import { Icon } from './primitives'

const percent = (context) => Math.max(0, Math.min(1, (context.used || 0) / context.size))
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
const full = new Intl.NumberFormat('en-US')
const windows = (usage) => usage?.state === 'ok' && !usage.stale ?
  usage.windows.filter((w) => Number.isFinite(w.usedPercent) &&
    (!w.resetsAt || Date.parse(w.resetsAt) > Date.now())) : []
const reset = (when) => {
  const minutes = Math.ceil((Date.parse(when) - Date.now()) / 60_000)
  if (!(minutes > 0)) return ''
  const hours = Math.floor(minutes / 60)
  return hours >= 24 ? `${Math.floor(hours / 24)}d ${hours % 24}h` : hours > 0 ? `${hours}h ${minutes % 60}m` : `${minutes}m`
}

/** An arc of the ring from `from` to `to`, shares of the whole turn from the top, clockwise. */
function arc(from, to) {
  const point = (share) => {
    const angle = (share / 100) * 2 * Math.PI - Math.PI / 2
    return `${(7 + 5.5 * Math.cos(angle)).toFixed(3)} ${(7 + 5.5 * Math.sin(angle)).toFixed(3)}`
  }
  return `M${point(from)}A5.5 5.5 0 ${to - from > 50 ? 1 : 0} 1 ${point(to)}`
}
/** The share used as a still ring: what is used and what is left are two arcs that meet and
 *  never overlap; the plan's share has a dashed track. */
function Ring({ used, plan }) {
  const share = Math.max(0, Math.min(100, used))
  const whole = (className) => <circle cx="7" cy="7" r="5.5" className={className} />
  return <svg className="ring-meter" viewBox="0 0 14 14" aria-hidden="true" data-plan={plan ? '' : undefined}>
    {share <= 0 ? whole('left') : share >= 100 ? whole('used') : <>
      <path className="left" d={arc(share, 100)} /><path className="used" d={arc(0, share)} />
    </>}
  </svg>
}
export const tone = (used) => used >= 90 ? 'full' : used >= 75 ? 'high' : undefined

const grace = 150
/** The card a pointer opened closes once the pointer has been off both it and its button for a
 *  moment; one opened by a click or a key stays until it is closed. */
function useHoverCard(panel, on) {
  const timer = useRef(0)
  const hovered = useRef(false)
  const later = (run, delay) => { clearTimeout(timer.current); timer.current = setTimeout(run, delay) }
  useEffect(() => () => clearTimeout(timer.current), [])
  useEffect(() => {
    if (!on) { hovered.current = false; return }
    if (!hovered.current) return
    const over = (e) => {
      if (e.target.closest?.('.panel.card, #usage')) clearTimeout(timer.current)
      else later(() => panel.close(false), grace)
    }
    const gone = () => later(() => panel.close(false), grace)
    document.addEventListener('mouseover', over)
    document.documentElement.addEventListener('mouseleave', gone)
    return () => {
      document.removeEventListener('mouseover', over)
      document.documentElement.removeEventListener('mouseleave', gone)
    }
  }, [on])
  return {
    click(anchor) { clearTimeout(timer.current); hovered.current = false; panel.toggle('usage', anchor) },
    enter(anchor) {
      if (!panel.kind) later(() => { hovered.current = true; panel.show('usage', anchor) }, 200)
    },
    leave() { if (!on) clearTimeout(timer.current) },
  }
}

// A focus the keyboard gave opens the card as pointing does; a click's focus leaves it to the click.
const byKeyboard = (node) => {
  try { return node.matches(':focus-visible') } catch { return false /* A page that cannot tell. */ }
}

/** What the ring shows: the context's share, else the fullest plan window. */
function ringFace(context, usage) {
  const share = context?.size ? percent(context) * 100 : null
  const worst = windows(usage).reduce((most, w) => !most || w.usedPercent > most.usedPercent ? w : most, null)
  const shown = share ?? worst?.usedPercent ?? null
  const label = share !== null ? `${Math.round(share)}% of the context used`
    : worst ? `${worst.label}: ${Math.round(worst.usedPercent)}% used` : 'Usage'
  return { share, worst, shown, label }
}

export function UsageButton({ context, totals, usage }) {
  const panel = usePanel()
  const on = panel.kind === 'usage'
  const hover = useHoverCard(panel, on)
  const { share, shown, label } = ringFace(context, usage)
  return <button id="usage" type="button" aria-label={label} title={label} aria-haspopup="dialog"
    aria-expanded={on} data-tone={shown === null ? undefined : tone(shown)} hidden={shown === null && !totals}
    onClick={(e) => hover.click(e.currentTarget)} onMouseEnter={(e) => hover.enter(e.currentTarget)}
    onMouseLeave={hover.leave}
    onFocus={(e) => { if (byKeyboard(e.currentTarget)) hover.enter(e.currentTarget) }}>
    {shown !== null ? <><Ring used={shown} plan={share === null} /><span className="share">{Math.round(shown)}%</span></>
      : <Icon name="chart" />}
  </button>
}

const fields = [['Total tokens', 'totalTokens'], ['Input', 'inputTokens'], ['Cached input', 'cachedReadTokens'],
  ['Cache write', 'cachedWriteTokens'], ['Output', 'outputTokens'], ['Reasoning', 'thoughtTokens']]

const tokens = (sum) => typeof sum?.totalTokens === 'number' ? sum.totalTokens
  : (sum?.inputTokens || 0) + (sum?.outputTokens || 0)

/** The card's contents: the context, the last turn, this chat, the plan's windows. */
export function UsageCard({ context, totals, turn, usage, onCompact, refresh }) {
  const [reading, setReading] = useState(false)
  const share = context?.size ? percent(context) : null
  const rows = fields.filter(([, key]) => typeof totals?.[key] === 'number')
    .map(([label, key]) => [label, full.format(totals[key])])
  if (typeof context?.cost?.amount === 'number') {
    const { amount, currency = 'USD' } = context.cost
    const format = /^[a-zA-Z]{3}$/.test(currency) ?
      new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 4 }) : full
    rows.push(['Cost', format.format(amount)])
  }
  const limits = windows(usage)
  return <>
    {share !== null && <>
      <p className="head">Context</p>
      <div className="meter"><i style={{ width: `${(share * 100).toFixed(1)}%` }} /></div>
      <p className="detail">{Math.round(share * 100)}% · {compact.format(context.used || 0)} / {compact.format(context.size)} tokens</p>
    </>}
    {turn && <dl><div className="kv"><dt>Last Turn</dt><dd>{full.format(tokens(turn))} tokens</dd></div></dl>}
    <p className="head">This Chat</p>
    {rows.length ? <dl>{rows.map(([label, value]) => <div className="kv" key={label}>
      <dt>{label}</dt><dd>{value}</dd>
    </div>)}</dl> : <p className="none">No Usage</p>}
    {limits.length > 0 && <hr className="sep" />}
    {limits.map((window, index) => <div key={window.id}>
      <p className="head">{window.label}: {Math.round(window.usedPercent)}% used
        {index === 0 && refresh && <button type="button" className="btn plain ico usage-refresh"
          aria-label="Refresh Usage" title="Refresh usage" disabled={reading} onClick={() => {
            setReading(true)
            void refresh().finally(() => setReading(false))
          }}><Icon name="retry" /></button>}</p>
      <div className="meter"><i style={{ width: `${window.usedPercent}%` }} /></div>
      {reset(window.resetsAt) && <p className="detail">Resets in {reset(window.resetsAt)}</p>}
    </div>)}
    {onCompact && <div className="do"><button type="button" className="btn compact-now" onClick={onCompact}>Compact Now</button></div>}
  </>
}
