//! The editor's stable mounts for the editing engine and preview.
import React from 'react'

export function Editor() {
  return (
    <>
      <div id="bar" role="status" hidden>
        <span id="said"></span>
      </div>
      <div id="w" className="tw:relative">
        <div id="e"></div>
        <div id="p" tabIndex={-1} hidden></div>
        <button id="mode" className="ico" type="button" hidden>
          <svg className="to-edit" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M3 13l.7-2.8L11 2.9a1.5 1.5 0 0 1 2.1 2.1L5.8 12.3 3 13zM9.8 4.1l2.1 2.1" />
          </svg>
          <svg className="to-read" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8s-2.4 4.5-6.5 4.5S1.5 8 1.5 8zM8 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4z" />
          </svg>
        </button>
      </div>
    </>
  )
}
