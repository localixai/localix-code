//! The shared find bar used by the browser and terminal search adapters.
import React from 'react'

export function Find() {
  return (
    <div id="find" className="finds" role="search" hidden>
      <label className="field">
        <input
          id="find-q"
          type="text"
          placeholder="Find"
          aria-label="Find"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
        />
      </label>
      <span id="find-n" role="status" aria-live="polite"></span>
      <button
        id="find-previous"
        className="btn plain ico"
        type="button"
        title="Show the previous match"
        aria-label="Show the previous match"
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M4 10l4-4 4 4" />
        </svg>
      </button>
      <button
        id="find-next"
        className="btn plain ico"
        type="button"
        title="Show the next match"
        aria-label="Show the next match"
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M4 6l4 4 4-4" />
        </svg>
      </button>
      <button
        id="find-close"
        className="btn plain ico"
        type="button"
        title="Close the find bar"
        aria-label="Close the find bar"
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />
        </svg>
      </button>
    </div>
  )
}
