//! The composer owns the draft and selection; the ACP session only receives submitted text.
import React, { useLayoutEffect, useRef, useState } from 'react'
import { Action, Icon } from './primitives'
import { ModeControls } from './settings'
import { Suggestions, useSuggestions } from './suggestions'

const permissionOrder = ['reject_once', 'reject_always', 'allow_always', 'allow_once']

function Permissions({ asks, answer }) {
  return <div id="asks">{asks.map(({ id, toolCall, options = [] }) => {
    const title = toolCall?.title || 'go on'
    const input = toolCall?.rawInput || {}
    const detail = input.command || input.file_path || input.path || input.url
    const choices = [...options].sort((a, b) => permissionOrder.indexOf(a.kind) - permissionOrder.indexOf(b.kind))
    return <div className="ask" role="group" aria-label={`The agent asks to ${title}`} key={id}>
      <small>The agent asks to</small><p>{title}</p>
      {detail && <pre>{String(detail)}</pre>}
      <div className="do">{choices.map((choice) =>
        <button type="button" key={choice.optionId} className={`btn${choice.kind === 'allow_once' ? ' go' : ''}`}
          onClick={() => answer(id, { outcome: 'selected', optionId: choice.optionId })}>{choice.name}</button>
      )}</div>
    </div>
  })}</div>
}

function Status({ status }) {
  return <div className="status" id="status" data-on={status ? '' : undefined} aria-live="polite"><div>
    {status && <div className="row" role={status.tone === 'bad' ? 'alert' : 'status'}>
      <Icon name={status.icon} className={status.tone} />
      <span className="words"><b>{status.words}</b>
        {status.code && <> <code>{status.code}</code></>}
        {status.detail && <span> {status.detail}</span>}
      </span>
      <span className="acts">{status.actions?.map(([label, icon, run]) =>
        <Action key={label} label={label} icon={icon} run={run} />)}</span>
    </div>}
  </div></div>
}

function Field({ state, chat, children }) {
  const [draft, setDraft] = useState('')
  const input = useRef(null)
  const fit = useRef(null)
  const selection = useRef(null)
  const focus = useRef(state.focus)
  const disabled = !state.linked || state.switching
  const menu = useSuggestions({
    input, chat, known: state.commands, enabled: !disabled,
    replace(text, caret) { selection.current = caret; setDraft(text) },
  })
  useLayoutEffect(() => {
    const node = input.current
    if (selection.current !== null) {
      node.setSelectionRange(selection.current, selection.current)
      selection.current = null
    }
    fit.current?.()
  }, [draft])
  useLayoutEffect(() => {
    const node = input.current
    fit.current = () => {
      node.style.height = '44px'
      node.style.height = `${Math.min(Math.max(node.scrollHeight - 12, 44), 176)}px`
    }
    fit.current()
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width === width) return
      width = entry.contentRect.width
      fit.current()
    })
    let width = node.clientWidth
    observer.observe(node)
    return () => { observer.disconnect(); fit.current = null }
  }, [])
  useLayoutEffect(() => {
    if (focus.current !== state.focus) {
      focus.current = state.focus
      input.current.focus()
    }
  }, [state.focus])
  const submit = () => {
    if (disabled || state.configuring) return
    if (state.busy) return chat.stop()
    if (!draft.trim()) return
    menu.shut()
    setDraft('')
    chat.prompt(draft)
  }
  function key(e) {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    if (menu.key(e)) e.preventDefault()
    else if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      if (!state.busy) submit()
    } else if (e.key === 'Escape' && state.busy) { e.preventDefault(); chat.stop() }
  }
  const label = state.busy ? 'Stop' : 'Send'
  return <div className="surface" id="surface" onMouseDown={(e) => {
    if (e.target === e.currentTarget || e.target.classList.contains('actions')) {
      e.preventDefault()
      input.current.focus()
    }
  }}>
    <Status status={state.status} />
    <Suggestions menu={menu} hasCommands={!!state.commands.length} />
    <textarea id="input" ref={input} rows={1} value={draft} placeholder={state.session && !state.unsent ? 'Reply…' : 'Ask anything'}
      aria-label="Message" aria-autocomplete="list" aria-controls="inline"
      aria-activedescendant={menu.items?.length ? `opt${menu.at}` : undefined} disabled={disabled}
      onChange={(e) => { setDraft(e.target.value); if (!e.nativeEvent.isComposing) menu.refresh() }}
      onClick={menu.refresh} onSelect={menu.refresh} onCompositionEnd={menu.refresh} onBlur={menu.shut} onKeyDown={key} />
    <div className="actions">{children}
      <button id="send" type="button" title={label} aria-label={label} onClick={submit}
        data-stop={state.busy ? '' : undefined} disabled={disabled || state.configuring || (!state.busy && !draft.trim())}>
        <Icon name={state.busy ? 'stop' : 'send'} grid={24} />
      </button>
    </div>
  </div>
}

export function Composer({ state, chat, options, bridge, children }) {
  return <div id="dock">
    {children}
    <Permissions asks={state.asks} answer={chat.answer} />
    <Field state={state} chat={chat}>
      <ModeControls options={options} native={bridge.menu} choose={chat.choose} />
    </Field>
  </div>
}
