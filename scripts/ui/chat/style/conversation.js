//! The chat's conversation styles, installed with the React root.
export default `
/* The conversation: one size for the reading text, 13/20, headings set apart by weight. */
#scroll{flex:1;min-height:0;overflow-y:auto;scrollbar-gutter:stable both-edges}
#log{max-width:calc(var(--read) + 2 * var(--chat-inset));margin:0 auto;padding:12px var(--chat-inset) 32px;display:flex;flex-direction:column;gap:20px;min-height:100%}
.turn{display:flex;flex-direction:column;gap:6px}

/* A faint tint marks the person's side, with the composer's corner and edge. */
.you{align-self:flex-end;max-width:min(85%,560px);padding:8px var(--chat-text-inset);border:1px solid var(--surface-edge);
  border-radius:var(--r-4);background:var(--ov-1);font-size:13px;line-height:20px;
  white-space:pre-wrap;overflow-wrap:anywhere;user-select:text;-webkit-user-select:text;cursor:auto}

/* The agent's answer: a document, no frame. flowdown draws it with the page's own colours. */
.say{user-select:text;-webkit-user-select:text;cursor:auto}
.say .flowdown{--fd-fg:var(--fg);--fd-fg-soft:var(--ink-2);--fd-fg-faint:var(--ink-2);--fd-bg:var(--solid);
  --fd-border:var(--line);--fd-border-subtle:var(--line);--fd-border-strong:var(--ov-4);--fd-code-bg:var(--ov-1);
  --fd-link:var(--fg);--fd-focus:var(--focus);--fd-font-mono:var(--mono);font-size:13px;line-height:20px}
.say .flowdown :is(h1,h2,h3,h4,h5,h6){font-size:13px;line-height:20px;font-weight:600}
.say .flowdown h1{font-size:15px;line-height:20px;font-weight:600}
.say .flowdown :is(h2,h3){font-size:13px;line-height:20px;font-weight:700}
.say .flowdown pre{font-size:12px;line-height:18px}
.say .flowdown :not(pre)>code{font-size:12px;line-height:18px}
.say .flowdown a{cursor:pointer}

/* Thinking and a tool are one kind of disclosure row: 28 pt, the chevron leading and turning,
   what it holds on a hairline rail under the chevron. */
.fold>button,.tool :is(.tool-row,.chain-thought,.tool-details)>button,.tool-chain>button,.tool-face{display:flex;align-items:center;gap:6px;
  width:100%;max-width:100%;height:28px;padding:0 6px;border:0;border-radius:var(--r-2);background:none;text-align:left;
  color:var(--ink-2);font-size:13px;line-height:16px;transition:background-color var(--t-out) var(--ease),color var(--t-out) var(--ease)}
.fold>button:hover,.tool :is(.tool-row,.chain-thought,.tool-details)>button:hover,.tool-chain>button:hover{background:var(--ov-2);color:var(--fg);transition:none}
.fold>button:active,.tool :is(.tool-row,.chain-thought,.tool-details)>button:active,.tool-chain>button:active{background:var(--ov-3)}
.chev{flex:none;width:16px;height:16px;transition:transform 180ms var(--soft)}
.lx-disclosure[data-open]>button>.chev{transform:rotate(90deg)}
.think>button{font-style:italic}
.think .body{margin:2px 0 6px 14px;padding:2px 0 2px 12px;border-left:.5px solid var(--line);color:var(--ink-2);font-size:13px;line-height:20px;font-style:italic;white-space:pre-wrap;user-select:text;-webkit-user-select:text}
.spin{display:inline-block;flex:none;width:12px;height:12px;border-radius:50%;border:1.5px solid var(--ov-3);border-top-color:var(--fg);animation:turn .7s linear infinite}
@keyframes turn{to{transform:rotate(360deg)}}
.plan{padding:12px 14px;border:1px solid var(--surface-edge);border-radius:var(--r-4);background:var(--ov-1);font-size:13px;line-height:20px}
.plan b{display:block;font-size:12px;line-height:15px;font-weight:600;color:var(--ink-2)}
.plan-priority{display:inline-flex;margin-right:4px;color:var(--ink-2);vertical-align:-2px}
.plan-priority svg{width:14px;height:14px}
.ring{width:12px;height:12px;border-radius:50%;box-shadow:inset 0 0 0 1.5px var(--ov-4)}
/* A failed turn ends in the reading column, not in a second floating notice. */
.end{display:flex;flex-direction:column;align-items:flex-start;gap:4px;padding-inline-start:12px;border-inline-start:.5px solid var(--line)}
.end .line{display:inline-flex;align-items:center;gap:6px;max-width:100%;color:var(--ink-2);font-size:12px;line-height:15px;font-weight:600}
.end .line svg{width:14px;height:14px;color:var(--red)}
.end .label{overflow-wrap:anywhere}
.end pre{margin:0;padding:0 0 4px;font:11px/14px var(--mono);color:var(--ink-2);white-space:pre-wrap;overflow-wrap:anywhere;user-select:text;-webkit-user-select:text}
.end-detail{max-width:100%;margin:0;color:var(--ink-2);font-size:12px;line-height:15px;overflow-wrap:anywhere;user-select:text;-webkit-user-select:text}
.end details{max-width:100%;color:var(--ink-2);font-size:11px;line-height:14px}
.end>.btn{margin-top:2px}
.btn.act{gap:4px;padding:0 8px}
.btn.act svg{width:14px;height:14px}

@keyframes fade-in{from{opacity:0}}
.turn,.say,.think,.tool,.plan,.end{animation:fade-in .2s var(--soft) both}
.working{display:flex;align-items:center;gap:8px;height:28px;padding:0 6px;color:var(--ink-2);user-select:none;-webkit-user-select:none}
`
