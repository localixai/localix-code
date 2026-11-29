//! Session usage has one compact indicator and a detailed card.
import React, { useEffect, useRef } from 'react'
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

export function UsageButton({ context, totals, usage }) {
  const panel = usePanel()
  const timer = useRef(0)
  const on = panel.kind === 'usage'
  const later = (run, delay) => { clearTimeout(timer.current); timer.current = setTimeout(run, delay) }
  useEffect(() => () => clearTimeout(timer.current), [])
  const share = context?.size ? percent(context) : null
  const limits = windows(usage)
  const main = limits[0]?.usedPercent ?? (share === null ? null : share * 100)
  return <button id="usage" type="button" aria-label="Usage" aria-haspopup="dialog" aria-expanded={on}
    hidden={main === null && !totals} onClick={(e) => {
      clearTimeout(timer.current)
      panel.toggle('usage', e.currentTarget)
    }} onMouseEnter={(e) => {
      const anchor = e.currentTarget
      if (!panel.kind) later(() => panel.show('usage', anchor), 200)
    }} onMouseLeave={() => {
      clearTimeout(timer.current)
      if (on) later(() => { if (!document.querySelector('.panel.card:hover, #usage:hover')) panel.close(false) }, 100)
    }}>
    {main !== null ? <>
      <span className="usage-meter" aria-hidden="true"><i style={{ width: `${Math.max(0, Math.min(main, 100))}%` }} /></span>
      {limits.length ? <span className="usage-readings">{limits.slice(0, 2).map((w) =>
        <span key={w.id} title={w.label}>{Math.round(w.usedPercent)}% {reset(w.resetsAt)}</span>)}</span> :
        <span>{Math.round(main)}%</span>}
    </> : <Icon name="chart" />}
  </button>
}

const fields = [['Total tokens', 'totalTokens'], ['Input', 'inputTokens'], ['Cached input', 'cachedReadTokens'],
  ['Cache write', 'cachedWriteTokens'], ['Output', 'outputTokens'], ['Reasoning', 'thoughtTokens']]

export function UsageCard({ context, totals, usage }) {
  const share = context?.size ? percent(context) : null
  const rows = fields.filter(([, key]) => typeof totals?.[key] === 'number')
    .map(([label, key]) => [label, full.format(totals[key])])
  if (typeof context?.cost?.amount === 'number') {
    const { amount, currency = 'USD' } = context.cost
    const format = /^[a-zA-Z]{3}$/.test(currency) ?
      new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 4 }) : full
    rows.push(['Cost', format.format(amount)])
  }
  return <>
    {windows(usage).map((window) => <div key={window.id}>
      <p className="head">{window.label}: {Math.round(window.usedPercent)}% used</p>
      <div className="meter"><i style={{ width: `${window.usedPercent}%` }} /></div>
      {reset(window.resetsAt) && <p className="detail">Resets in {reset(window.resetsAt)}</p>}
    </div>)}
    {share !== null && <>
      <p className="head">Context {Math.round(share * 100)}% full</p>
      <div className="meter"><i style={{ width: `${(share * 100).toFixed(1)}%` }} /></div>
      <p className="detail">{compact.format(context.used || 0)} of {compact.format(context.size)} tokens</p>
      <div className="sep" />
    </>}
    <p className="head">Session Total</p>
    {rows.length ? <dl>{rows.map(([label, value]) => <div className="kv" key={label}>
      <dt>{label}</dt><dd>{value}</dd>
    </div>)}</dl> : <p className="none">No recorded usage yet.</p>}
  </>
}
