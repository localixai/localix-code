//! The chat's layout styles, installed with the React root.
export default `
/* The chat. One column of reading width: two quiet conversation actions in the corner;
   the conversation, the person's words in a tinted card at the right and the agent's
   answer as a document (flowdown) at full width, its thinking and tools as folding lines; and
   the composer at the foot. The frame supplies the document and raised surfaces, so
   the composer and overlays stay legible over either glass or a solid window. */
:root{--solid:var(--surface-base);--card:var(--surface-raised);--mono:ui-monospace,"SF Mono",SFMono-Regular,Menlo,monospace;
  --chat-menu:color-mix(in srgb,var(--solid) 94%,var(--fg));
  --read:780px;--chat-inset:16px;--chat-text-inset:12px;--ok:#2f9e44;--bad:#c92a2a;--warn:#9a4a0a;--soft:cubic-bezier(.22,1,.36,1)}
@media (prefers-color-scheme: dark){:root{--ok:#51cf66;--bad:#ff6b6b;--warn:#ffb47c}}
@media (max-width:440px){:root{--chat-inset:8px}}
*{box-sizing:border-box}
body{margin:0;height:100vh;display:flex;flex-direction:column;color:var(--fg);font:14px/1.6 var(--ui-font,var(--ui-sys));
  -webkit-font-smoothing:antialiased;cursor:default;overflow:hidden}
#chat{display:flex;flex:1;flex-direction:column;min-height:0}
button,textarea{font:inherit;color:inherit}
html ::selection{background:var(--ov-4)}
svg{flex:none;width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}

/* Floating chat UI must cover text without adding another layer of blur to the glass. */
:is(.panel,.lx-toast){border:1px solid var(--surface-edge);border-radius:var(--r-4);background:var(--chat-menu);box-shadow:var(--sh-hair)}
@media (forced-colors:active){:is(.panel,.lx-toast){background:Canvas;border-color:CanvasText}}

.chat-actions{height:var(--pane-tabs);gap:2px;padding:0 8px}
.chat-footer{min-height:28px;gap:4px;padding:0 8px;border-top:.5px solid var(--ov-2)}
.chat-footer .usage-agent{flex:none;color:var(--ink-2)}
.chat-footer #model{flex:0 1 auto;min-width:0;display:flex}
.chat-footer #model .chip{height:24px;max-width:100%;min-width:0;flex:0 1 auto;padding:0 4px;font-size:11px;line-height:14px}
.chat-footer #model .name{min-width:0;overflow:hidden;text-overflow:ellipsis}
.chat-footer #usage{flex:0 2 auto}
.chat-footer .usage-refresh{width:22px;height:24px}
.chat-footer .usage-refresh svg{width:12px;height:12px}
.chat-footer .terminal-jump{flex:none;height:24px;gap:4px;padding:0 4px;color:var(--ink-2);font-size:11px;line-height:14px}
.chat-footer .terminal-jump svg{width:14px;height:14px}
@media (max-width:380px){.chat-footer:has(#model) .usage-readings span+span{display:none}}
`
