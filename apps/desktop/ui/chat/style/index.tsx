//! Style modules follow the same surface boundaries as the chat.
import React, { memo } from 'react'
import { Style } from '../../shared/style'
import motion from '../../shared/motion.css' with { type: 'text' }
import stepFlow from '../../shared/step-flow.css' with { type: 'text' }
import toast from '../../shared/toast.css' with { type: 'text' }
import layout from './layout.css' with { type: 'text' }
import conversation from './conversation.css' with { type: 'text' }
import composer from './composer.css' with { type: 'text' }
import panels from './panels.css' with { type: 'text' }
import activity from './activity.css' with { type: 'text' }
import context from './context.css' with { type: 'text' }

const styles = layout + conversation + activity + composer + context + panels + motion + stepFlow + toast
// The sheet is one constant string, put into the page once and never drawn again.
export const ChatStyle = memo(function ChatStyle() {
  return <Style>{styles}</Style>
})
