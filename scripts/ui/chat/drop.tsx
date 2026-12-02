//! Files and folders let go anywhere over the chat become chips of the draft. The host gives the
//! paths of what the Finder or the side's tree let go (`dropped`, `context.ts`); the page reads
//! the pictures itself, and the paths of a `text/uri-list` where a drag carries one. While a drag
//! that the chat takes is over it, a line runs round the whole page, over what is there and
//! moving none of it; it goes on the page's own drop, without waiting for the host.
import React, { useEffect, useState } from 'react'
import { isPicture, pictureBytes, takesDrag, urisToPaths } from './dragged'
import type { ImageRef } from './prompt-blocks'
import type { Chat } from './session'

/** A picture as the ref a prompt sends inline; null for what is no picture or too heavy. */
function picture(file: File): Promise<ImageRef | null> {
  if (!isPicture(file) || file.size > pictureBytes) return Promise.resolve(null)
  return new Promise((resolve) => {
    const reader = new FileReader()
    reader.onload = () => resolve({ kind: 'image', name: file.name || 'Image', mime: file.type,
      data: String(reader.result).replace(/^data:[^,]*,/, '') })
    reader.onerror = () => resolve(null)
    reader.readAsDataURL(file)
  })
}

/** What a drag carries, where it is one the chat takes; none for any other. */
const carried = (event: DragEvent): DataTransfer | null =>
  takesDrag(event.dataTransfer?.types) ? event.dataTransfer : null

/** Whether a drag the chat takes is over the page, and what a drop does. */
export function useDrop(chat: Pick<Chat, 'attach' | 'attachPaths' | 'fill'>, enabled: boolean): boolean {
  const [over, setOver] = useState(false)
  useEffect(() => {
    if (!enabled) return
    let depth = 0
    const enter = (event: DragEvent) => {
      if (!carried(event)) return
      event.preventDefault()
      depth++
      setOver(true)
    }
    const hover = (event: DragEvent) => {
      const data = carried(event)
      if (!data) return
      event.preventDefault()
      data.dropEffect = 'copy'
    }
    const leave = (event: DragEvent) => {
      if (!carried(event)) return
      depth = Math.max(0, depth - 1)
      if (!depth) setOver(false)
    }
    const drop = (event: DragEvent) => {
      const data = carried(event)
      if (!data) return
      event.preventDefault()
      depth = 0
      setOver(false)
      // A picture from the Finder goes as itself, not as its path.
      const files = [...(data.files || [])].filter(isPicture)
      const pictured = new Set(files.map((file) => file.name))
      const paths = urisToPaths(data.getData('text/uri-list'))
        .filter((path) => !pictured.has(path.slice(path.lastIndexOf('/') + 1)))
      if (paths.length) void chat.attachPaths(paths)
      void Promise.all(files.map(picture)).then((refs) => {
        const pictures = refs.filter((ref): ref is ImageRef => ref !== null)
        if (pictures.length) chat.attach(pictures)
      })
      chat.fill({})
    }
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragover', hover)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragover', hover)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
    }
  }, [chat, enabled])
  return over
}

/** The line round the page while a drag the chat takes is over it. */
export function DropLine({ over }: { over: boolean }) {
  return <div className="drop-line" data-over={over ? '' : undefined} aria-hidden="true" />
}
