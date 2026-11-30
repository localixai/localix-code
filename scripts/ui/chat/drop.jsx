//! Files and folders let go anywhere over the chat become chips of the draft. The host gives the
//! paths of what the Finder or the side's tree let go (`dropped`, `context.js`); the page reads
//! the pictures itself, and the paths of a `text/uri-list` where a drag carries one. While a drag
//! that the chat takes is over it, a line runs round the whole page, over what is there and
//! moving none of it; it goes on the page's own drop, without waiting for the host.
import React, { useEffect, useState } from 'react'
import { isPicture, pictureBytes, takesDrag, urisToPaths } from './dragged'

/** A picture as the ref a prompt sends inline; null for what is no picture or too heavy. */
function picture(file) {
  if (!isPicture(file) || file.size > pictureBytes) return Promise.resolve(null)
  return new Promise((resolve) => {
    const reader = new FileReader()
    reader.onload = () => resolve({ kind: 'image', name: file.name || 'Image', mime: file.type,
      data: String(reader.result).replace(/^data:[^,]*,/, '') })
    reader.onerror = () => resolve(null)
    reader.readAsDataURL(file)
  })
}

/** Whether a drag the chat takes is over the page, and what a drop does. */
export function useDrop(chat, enabled) {
  const [over, setOver] = useState(false)
  useEffect(() => {
    if (!enabled) return
    let depth = 0
    const takes = (event) => takesDrag(event.dataTransfer?.types)
    const enter = (event) => {
      if (!takes(event)) return
      event.preventDefault()
      depth++
      setOver(true)
    }
    const hover = (event) => {
      if (!takes(event)) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
    }
    const leave = (event) => {
      if (!takes(event)) return
      depth = Math.max(0, depth - 1)
      if (!depth) setOver(false)
    }
    const drop = (event) => {
      if (!takes(event)) return
      event.preventDefault()
      depth = 0
      setOver(false)
      // A picture from the Finder goes as itself, not as its path.
      const files = [...(event.dataTransfer.files || [])].filter(isPicture)
      const pictured = new Set(files.map((file) => file.name))
      const paths = urisToPaths(event.dataTransfer.getData('text/uri-list'))
        .filter((path) => !pictured.has(path.split('/').at(-1)))
      if (paths.length) void chat.attachPaths(paths)
      void Promise.all(files.map(picture)).then((refs) => {
        const pictures = refs.filter(Boolean)
        if (pictures.length) chat.attach(pictures)
      })
      chat.fill({})
    }
    const events = { dragenter: enter, dragover: hover, dragleave: leave, drop }
    for (const [name, run] of Object.entries(events)) window.addEventListener(name, run)
    return () => { for (const [name, run] of Object.entries(events)) window.removeEventListener(name, run) }
  }, [chat, enabled])
  return over
}

/** The line round the page while a drag the chat takes is over it. */
export function DropLine({ over }) {
  return <div className="drop-line" data-over={over ? '' : undefined} aria-hidden="true" />
}
