//! The chat's conversation styles, installed with the React root.
export default `
/* The conversation. */
#scroll{flex:1;min-height:0;overflow-y:auto;scrollbar-gutter:stable both-edges;mask-image:linear-gradient(to bottom,transparent,#000 12px,#000 calc(100% - 16px),transparent)}
#log{max-width:calc(var(--read) + 2 * var(--chat-inset));margin:0 auto;padding:12px var(--chat-inset) 32px;display:flex;flex-direction:column;gap:20px;min-height:100%}
.empty-chat{margin:auto;text-align:center;font-size:13px;color:var(--ink-3);user-select:none;-webkit-user-select:none}
@keyframes rise{from{opacity:0;transform:translateY(6px)}}
.turn{display:flex;flex-direction:column;gap:6px;animation:rise .3s var(--soft) both}

/* A short tint marks the person's side without covering the window's material. */
.you{align-self:flex-end;max-width:min(85%,560px);padding:8px var(--chat-text-inset);border:1px solid var(--surface-edge);
  border-radius:var(--r-4);background:var(--ov-1);
  white-space:pre-wrap;overflow-wrap:anywhere;user-select:text;-webkit-user-select:text;cursor:auto}

/* The agent's answer: a document, no frame. flowdown draws it with the page's own colours. */
.say{user-select:text;-webkit-user-select:text;cursor:auto}
.say .flowdown{--fd-fg:var(--fg);--fd-fg-soft:var(--ink-2);--fd-fg-faint:var(--ink-3);--fd-bg:var(--solid);
  --fd-border:var(--ov-3);--fd-border-subtle:var(--ov-2);--fd-border-strong:var(--ov-4);--fd-code-bg:var(--ov-1);
  --fd-link:var(--fg);--fd-focus:var(--focus);--fd-font-mono:var(--mono);font-size:14.5px;line-height:1.7}
.say .flowdown a{cursor:pointer}

/* Thinking: an italic line that opens on a dashed rail. A tool: its mark, its name, what it is
   about in the monospaced face and its time, opening on a solid rail. */
.fold>button{display:flex;align-items:center;gap:8px;max-width:100%;min-height:26px;padding:2px 0;border:0;background:none;text-align:left;color:var(--ink-3);font-size:13px;line-height:18px;cursor:pointer}
.fold>button:hover{color:var(--ink-2)}
.fold .chev{width:12px;height:12px;transition:transform .2s var(--soft)}
.fold[data-open]>button .chev{transform:rotate(90deg)}
.think>button{font-style:italic}
.think .body{margin:4px 0 6px 5px;padding:2px 0 2px 16px;border-left:1px dashed var(--ov-4);color:var(--ink-3);font-size:13px;line-height:1.65;font-style:italic;white-space:pre-wrap;user-select:text;-webkit-user-select:text}
.spin{display:inline-block;flex:none;width:12px;height:12px;border-radius:50%;border:1.5px solid var(--ov-3);border-top-color:var(--fg);animation:turn .7s linear infinite}
@keyframes turn{to{transform:rotate(360deg)}}
.plan{padding:12px 14px;border:1px solid var(--surface-edge);border-radius:var(--r-4);background:var(--ov-1);font-size:13px;line-height:1.5}
.plan b{display:block;font-size:12px;font-weight:600;color:var(--ink-3)}
.plan-priority{display:inline-flex;margin-right:5px;color:var(--ink-2);vertical-align:middle}
.plan-priority svg{width:12px;height:12px}
.ring{width:12px;height:12px;border-radius:50%;box-shadow:inset 0 0 0 1.5px var(--ov-4)}
/* A failed turn ends in the reading column, not in a second floating notice. */
.end{display:flex;flex-direction:column;align-items:flex-start;gap:4px;padding-inline-start:10px;border-inline-start:1px solid var(--ov-3);animation:fade-in .2s var(--soft) both}
.end .line{display:inline-flex;align-items:center;gap:6px;max-width:100%;color:var(--ink-2);font-size:12px;line-height:16px;font-weight:600}
.end .line svg{width:12px;height:12px}
.end .label{overflow-wrap:anywhere}
button.label{cursor:pointer}
button.label:hover{color:var(--fg)}
.end pre{margin:0;padding:0 0 4px;font:11px/1.5 var(--mono);color:var(--ink-2);white-space:pre-wrap;overflow-wrap:anywhere;user-select:text;-webkit-user-select:text}
.end-detail{max-width:100%;margin:0;color:var(--ink-2);font-size:12px;line-height:16px;overflow-wrap:anywhere;user-select:text;-webkit-user-select:text}
.end details{max-width:100%;color:var(--ink-2);font-size:11px;line-height:16px}
.end>.act{margin-top:2px;color:var(--ink-2);font-size:12px;line-height:16px}
.act{flex:none;display:inline-flex;align-items:center;gap:4px;height:20px;padding:0 6px;border:1px solid color-mix(in srgb,currentColor 30%,transparent);border-radius:5px;background:none;
  font:inherit;font-weight:500;color:inherit;cursor:pointer;transition:background-color .15s var(--soft),color .15s var(--soft)}
.act:hover{background:var(--ov-2);color:var(--fg)}
.act svg{width:12px;height:12px}

@keyframes fade-in{from{opacity:0;transform:translateY(2px)}}
.turn,.say,.think,.tool,.plan{animation:fade-in .2s var(--soft) both}
.working{display:flex;align-items:center;gap:8px;color:var(--ink-3);font-size:13px;user-select:none;-webkit-user-select:none}
`
