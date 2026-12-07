//! The window's search, in the window's tokens (frame.css): the field in the bar's centre, which
//! takes what is typed in place, and the list under it drawn as the window's menus are (#menu):
//! the window's own glass under it, 28 pt rows, a section heading per type, the pick in the
//! accent. Light and dark, key and inactive (the accent turns grey), solid without glass, Increase
//! Contrast's lines; what moves is motion's (palette.tsx), stilled under Reduce Motion.
export const searchStyle = `
#sx{position:relative;display:flex;justify-content:center;min-width:0}
/* At rest the field is the bar itself: no line, no fill, its glass, words and keys in the quiet
   ink, as a secondary action is; pointed at, the grey fill a hover takes. Open, it is the top of
   one frame with its list, on the window's ground, framed as the chat's composer is. */
.sx-field{position:relative;display:flex;align-items:center;gap:6px;box-sizing:border-box;height:24px;width:clamp(160px,26vw,300px);
  padding:0 6px 0 8px;border:1px solid transparent;border-radius:var(--r-2);background:none;color:var(--ink-3);cursor:default;
  font:13px/16px var(--ui-font,var(--ui-sys));transition:background-color var(--t-out) var(--ease),color var(--t-out) var(--ease),
    width .18s var(--ease),border-radius .18s var(--ease)}
.sx-field:hover{background:var(--ov-2);color:var(--ink-2);transition:none}
.sx-field:active:not(.open){background:var(--ov-3)}
/* Open, it is the top of one frame with the list: as wide, its lower corners square. It lies over
   the bar, centred where it rests, so nothing beside it moves; what it covers steps aside (the
   strip's bar, strip.template.html). */
.sx-field.open{position:absolute;top:50%;left:50%;z-index:10;translate:-50% -50%;width:min(480px,calc(100vw - 16px));height:26px;background:var(--surface-base);border-color:var(--surface-focus);border-radius:var(--r-4) var(--r-4) 0 0;color:var(--ink-2)}
.sx-words{flex:1;min-width:0;height:100%;padding:0;border:0;background:none;color:inherit;font:inherit;text-align:left;cursor:default;outline:none}
.sx-field:has(.sx-words:focus-visible){outline:2px solid var(--focus);outline-offset:-1px}
.sx-input{flex:1;min-width:0;height:100%;padding:0;border:0;background:transparent;color:var(--ink);caret-color:var(--ink);outline:none;font:inherit}
.sx-input::placeholder{color:var(--ink-2);opacity:1}
.sx-keys{flex:none;color:var(--ink-3);font-size:11px;letter-spacing:.04em}
.sx-clear{display:grid;place-items:center;flex:none;width:18px;height:18px;padding:0;border:0;border-radius:var(--r-pill);background:var(--ov-2);color:var(--ink-2)}
.sx-clear:hover{background:var(--ov-3);color:var(--ink)}
.sx-clear .sx-glyph,.sx-clear .sx-glyph svg{width:12px;height:12px}
.sx-glyph{display:inline-grid;place-items:center;flex:none;width:16px;height:16px}
.sx-glyph svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.3;stroke-linecap:round;stroke-linejoin:round}
.sx-glyph .mk svg{fill:currentColor;stroke:none}
@media (max-width:820px){.sx-field:not(.open){width:28px;padding:0 6px}.sx-field:not(.open) .sx-words,.sx-field:not(.open) .sx-keys{display:none}}

/* The list as the composer's suggestions are: rows of 28 pt, the name in 13 pt with what was typed
   in bold, what it is in 11 pt of the quiet ink beside it, the pick a grey fill of the ink. */
.sx-drop{position:fixed;z-index:9;box-sizing:border-box;padding:4px;border:1px solid var(--surface-focus);border-top:.5px solid var(--line);
  border-radius:0 0 var(--r-4) var(--r-4);box-shadow:0 12px 28px rgba(0,0,0,.16);
  background:var(--surface-base);color:var(--ink);font:13px/16px var(--ui-font,var(--ui-sys));overflow:hidden}
.sx-scopes{position:relative;display:flex;gap:2px;padding:2px 2px 4px;margin-bottom:2px;border-bottom:.5px solid var(--ov-3);overflow-x:auto;scrollbar-width:none}
.sx-scope{position:relative;display:flex;align-items:center;gap:4px;height:22px;padding:0 8px;border:0;border-radius:var(--r-2);background:transparent;
  color:var(--ink-3);font:12px/16px var(--ui-font,var(--ui-sys));white-space:nowrap;outline:none}
.sx-scope:hover{color:var(--ink)}
.sx-scope[aria-selected=true]{color:var(--ink)}
.sx-scope:focus-visible{box-shadow:0 0 0 2px var(--focus)}
.sx-scope-on{position:absolute;top:2px;left:0;height:22px;border-radius:var(--r-2);background:var(--ov-2)}
.sx-scope>span{position:relative}
.sx-count{color:var(--ink-3);font-size:11px;font-variant-numeric:tabular-nums}
.sx-count.none{opacity:.5}
.sx-roll{display:inline-grid;overflow:hidden}
.sx-body{overflow:hidden}
.sx-list{max-height:min(420px,calc(100vh - 120px));overflow-y:auto;scrollbar-width:thin}
.sx-head-row{padding:6px 8px 2px;color:var(--ink-2);font-size:11px;line-height:14px;font-weight:600}
/* The first section's heading, counted among the sections alone: the pick is a sibling before
   them, and a rule that counted it would move every row by the heading's difference the moment
   the pick is drawn, after the pick had measured where its row was. */
.sx-rows>[role=group]:nth-child(1 of [role=group]) .sx-head-row{padding-top:2px}
.sx-row{position:relative;display:flex;align-items:center;gap:8px;height:28px;padding:0 8px;border-radius:var(--r-2);color:var(--fg);font-size:13px;line-height:16px;cursor:default}
.sx-rows{position:relative}
.sx-pick{position:absolute;top:0;left:0;right:0;border-radius:var(--r-2);background:var(--acc-sel);pointer-events:none}
.sx-row>:not(.sx-pick){position:relative}
.sx-row .sx-glyph{color:var(--ink-2)}
.sx-title{flex:0 1 auto;min-width:0;max-width:62%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sx-mark{font-weight:700}
.sx-detail{flex:1;min-width:0;color:var(--ink-2);font-size:11px;line-height:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sx-end{flex:none;margin-left:auto;padding-left:8px;color:var(--ink-2);font-size:11px;line-height:14px;letter-spacing:.04em;white-space:nowrap}
.sx-waits{flex:none;width:6px;height:6px;border-radius:50%;background:var(--accent)}
.sx-row[data-on]{color:var(--on-sel)}
.sx-row[data-on] :is(.sx-glyph,.sx-detail,.sx-end){color:inherit}
.sx-row[data-on] .sx-waits{background:var(--on-sel)}
.sx-none{margin:0;padding:6px 8px;color:var(--ink-2)}
.sx-none button{padding:0;border:0;background:none;color:var(--ink-2);font:inherit;text-decoration:underline;text-underline-offset:2px}
.sx-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
@media (prefers-color-scheme: dark){.sx-drop{box-shadow:0 12px 28px rgba(0,0,0,.40)}}
/* On glass the open field and its list are the window's own ground, the list's laid under it
   natively (pane.rs): the tone of the window and of the chat's composer, never a grey card. */
html[data-glass] .sx-field.open,html[data-glass] .sx-drop{background:transparent}
@media (prefers-contrast:more){.sx-drop{box-shadow:0 0 0 1px var(--line),var(--sh-pop)}.sx-field.open{box-shadow:inset 0 0 0 1px var(--line)}}
`
