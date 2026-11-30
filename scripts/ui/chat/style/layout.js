//! The chat's layout styles, installed with the React root.
export default `
/* The chat. One column of reading width: three quiet actions in the corner (New Conversation,
   History, Terminal); the conversation, the person's words in a tinted card at the right and
   the agent's answer as a document (flowdown) at full width, its thinking and tools as folding
   lines; and the composer as the pane's foot, with nothing under it. The frame supplies the
   document and raised surfaces, so the composer and overlays stay legible over either glass or
   a solid window. Every colour is a token of frame.css; status colours (--green --red
   --orange) only for status. */
:root{--solid:var(--surface-base);--mono:ui-monospace,"SF Mono",SFMono-Regular,Menlo,monospace;
  --chat-menu:color-mix(in srgb,var(--solid) 94%,var(--fg));
  --read:780px;--chat-inset:16px;--chat-text-inset:12px;--soft:cubic-bezier(.22,1,.36,1)}
@media (max-width:440px){:root{--chat-inset:8px}}
*{box-sizing:border-box}
body{margin:0;height:100vh;display:flex;flex-direction:column;color:var(--fg);font-family:var(--ui-font,var(--ui-sys));
  font-size:13px;line-height:16px;-webkit-font-smoothing:antialiased;cursor:default;overflow:hidden}
#chat{display:flex;flex:1;flex-direction:column;min-height:0}
button,textarea{font:inherit;color:inherit}
html ::selection{background:var(--ov-4)}
svg{flex:none;width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.4;stroke-linecap:round;stroke-linejoin:round}
hr.sep{height:0;margin:4px 8px;border:0;border-top:.5px solid var(--line)}

/* Floating chat UI covers text without adding another layer of blur to the glass. */
/* What floats over the chat is of the window's material, as its menus are: the ground shows
   through, blurred, under a thin coat; solid where the window is (Off, Reduce Transparency). */
:is(.panel,.lx-toast){border-radius:var(--r-4);background:var(--chat-menu);box-shadow:var(--sh-pop)}
html[data-glass]:not([data-reduced]) :is(.panel,.lx-toast){background:color-mix(in srgb,var(--chat-menu) 72%,transparent);
  -webkit-backdrop-filter:blur(30px) saturate(1.8);backdrop-filter:blur(30px) saturate(1.8)}
@media (forced-colors:active){:is(.panel,.lx-toast){background:Canvas;border:1px solid CanvasText}}

.chat-actions{height:var(--pane-tools);gap:2px;padding:0 8px}
`
