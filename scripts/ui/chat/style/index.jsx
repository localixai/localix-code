//! Style modules follow the same surface boundaries as the chat.
import React, { memo } from 'react'
import { Style } from '../../shared/style'
import { motionStyles } from '../../shared/motion'
import { stepFlowStyles } from '../../shared/step-flow'
import { toastStyle } from '../../shared/toast'
import layout from './layout'
import conversation from './conversation'
import composer from './composer'
import panels from './panels'
import activity from './activity'
import context from './context'

const styles = layout + conversation + activity + composer + context + panels + motionStyles + stepFlowStyles + toastStyle
// The sheet is one constant string, put into the page once and never drawn again.
export const ChatStyle = memo(function ChatStyle() {
  return <Style>{styles}</Style>
})
