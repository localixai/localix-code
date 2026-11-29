//! The chat coordinates its React surfaces without giving them access to the host protocol.
import React, { useLayoutEffect, useMemo, useSyncExternalStore } from 'react'
import { ChatActions, History } from './history'
import { Conversation } from './conversation'
import { Composer } from './composer'
import { PanelHost } from './panel'
import { activeAgent, ModelControls, placeOptions } from './settings'
import { ModelPicker } from './model-picker'
import { UsageCard } from './usage'
import { StatusBar } from './status-bar'
import { ChatStyle } from './style'
import { Toast } from '../shared/toast'
import { errorSummary } from './errors'
import { Icon } from './primitives'

export function Chat({ chat, bridge }) {
  const state = useSyncExternalStore(chat.subscribe, chat.snapshot)
  const options = useMemo(() => placeOptions(state.options), [state.options])
  const harness = state.harnesses.find((h) => h.id === activeAgent(options.model)) ??
    (state.harnesses.length === 1 ? state.harnesses[0] : undefined)
  const usage = harness ? state.usage[harness.id] : undefined
  useLayoutEffect(() => { document.title = `desk · ${state.title}` }, [state.title])
  return <PanelHost thread={state.thread} content={(kind, close) => {
    if (kind === 'history') return <History state={state} close={close} open={chat.open} />
    if (kind === 'model' && options.model) return <ModelPicker options={options} icons={state.icons}
      choose={chat.choose} native={bridge.menu} close={close} bridge={bridge} canProbe={state.unsent && !state.busy}
      configuring={state.configuring} />
    if (kind === 'usage') return <UsageCard context={state.context} totals={state.totals} usage={usage} />
    return null
  }}>
    <ChatStyle />
    <ChatActions state={state} fresh={chat.fresh} />
    <Conversation state={state} retry={chat.retry} openLink={bridge.openLink} />
    <Composer state={state} options={options} chat={chat} bridge={bridge}>
      {state.toast && <Toast title={state.toast.label} detail={errorSummary(state.toast.detail)}
      glyph={<Icon name="warn" />} dismiss={chat.dismissToast} />}
    </Composer>
    <StatusBar context={state.context} totals={state.totals} usage={usage} agent={options.model ? undefined : harness}
      model={<ModelControls options={options} icons={state.icons} agentIcon={harness?.icon}
        native={bridge.menu} choose={chat.choose} />}
      refresh={chat.refreshUsage} terminal={bridge.terminal} />
  </PanelHost>
}
