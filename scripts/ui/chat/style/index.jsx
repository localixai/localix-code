//! Style modules follow the same surface boundaries as the chat.
import React from 'react'
import { Style } from '../../shared/style'
import { motionStyles } from '../../shared/motion'
import { stepFlowStyles } from '../../shared/step-flow'
import { toastStyle } from '../../shared/toast'
import layout from './layout'
import conversation from './conversation'
import composer from './composer'
import panels from './panels'
import activity from './activity'

const styles = layout + conversation + activity + composer + panels + motionStyles + stepFlowStyles + toastStyle
export function ChatStyle() {
  return <Style>{styles}</Style>
}
