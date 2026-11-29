//! The chat's panels styles, installed with the React root.
export default `
/* A panel opens from its anchor and scrolls its list without moving its controls. */
.panel{position:fixed;z-index:10;display:flex;flex-direction:column;width:320px;max-height:min(480px,calc(100vh - 120px));overflow:hidden;box-sizing:border-box;
  max-width:calc(100vw - 16px);font:13px/16px var(--ui-font,var(--ui-sys));
  animation:pop var(--t-move) var(--ease) both;user-select:none;-webkit-user-select:none}
.panel.card{display:block;overflow:auto;overscroll-behavior:contain}
/* The model panel's agents: one row of them under the search, each its mark and name. */
.agent{flex:none;display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 10px 0 8px;border:0;border-radius:7px;background:transparent;color:var(--ink-2);font-size:12px;cursor:pointer;
  transition:background-color .12s var(--soft),color .12s var(--soft)}
.agent:hover{background:var(--ov-2);color:var(--fg)}
.agent[aria-selected=true]{background:var(--ov-3);color:var(--fg);font-weight:500}
.agent:focus-visible{outline:2px solid var(--focus);outline-offset:-1px}
.model-picker{width:min(360px,calc(100vw - 16px))}
.model-picker .agents{flex:none;display:flex;gap:4px;padding:6px;border-bottom:1px solid var(--ov-2)}
.model-picker .agent{flex:none;display:flex;align-items:center;gap:6px;white-space:nowrap;height:28px;padding:0 8px;border:0;border-radius:var(--r-2);background:none;color:var(--ink-2);font:inherit}
.model-picker .agent:hover{background:var(--ov-1);color:var(--fg)}
.model-picker .agent[aria-selected=true]{background:var(--ov-2);color:var(--fg)}
.model-picker .model-settings{flex:none;padding:4px 6px;border-top:1px solid var(--ov-2)}
.model-picker #reasoning-values{max-height:128px;overflow-y:auto}
.reasoning-bars{display:inline-flex;gap:2px;align-items:center;color:var(--ink-2)}
.reasoning-bars i{width:3px;height:8px;border-radius:1px;background:var(--ov-3)}
.reasoning-bars i[data-filled]{background:currentColor}
.model-picker .model-pin{width:28px;height:28px;flex:none}
.model-picker .model-pin[aria-pressed=true] svg{fill:currentColor}
@keyframes pop{from{opacity:0;transform:scale(.97)}}
.panel .search{flex:none;margin:6px;display:flex;align-items:center;gap:6px;height:28px;padding:0 8px;border-radius:6px;border:.5px solid var(--ov-3);background:var(--ov-1)}
.panel .search svg{width:14px;height:14px;opacity:.5}
.panel .search input{flex:1;min-width:0;border:0;outline:0;background:transparent;font:12px/16px inherit;font-family:inherit;color:var(--fg)}
.panel .search input::placeholder{color:var(--ink-3)}
.panel .list{flex:1;min-height:0;overflow-y:auto;padding:5px 4px}
.panel .group{display:flex;align-items:center;gap:6px;padding:6px 8px 3px;color:var(--ink-2);font-size:11px;line-height:14px;font-weight:600}
/* A neutral hover, a focus ring and a still selection distinguish the states. */
.panel .row{display:flex;align-items:center;gap:8px;width:100%;min-height:24px;padding:4px 8px;border:0;border-radius:var(--r-2);background:transparent;text-align:left;font-size:13px;line-height:16px;color:var(--fg);cursor:default;
  transition:background-color var(--t-out) var(--ease),color var(--t-out) var(--ease)}
.panel .row:hover:not(:disabled),.panel .row[data-active]{background:var(--ov-1);color:var(--fg);transition:none}
.panel .row:focus-visible{outline:1px solid var(--focus);outline-offset:-1px}
.panel .row:disabled{opacity:.5}
.panel .row:active:not(:disabled){background:var(--ov-3);transition:none}
.panel .row .text{flex:1;min-width:0;display:flex;flex-direction:column}
.panel .row .text b{font-weight:400;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.panel .row .text small{color:var(--ink-3);font-size:11px;line-height:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.panel .row .side{flex:none;max-width:40%;color:var(--ink-3);font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.panel .row .tick{flex:none;width:16px;height:16px;display:grid;place-items:center}
.panel .row .tick svg{width:14px;height:14px}
.panel .row>svg{width:14px;height:14px;color:var(--ink-2)}
.model-picker .search{margin:0;padding:0 12px;height:36px;border:0;border-bottom:1px solid var(--surface-edge);border-radius:0;background:transparent}
.model-picker .search:focus-within svg{opacity:1}
.model-picker .row[aria-pressed=true]{background:var(--ov-2)}
.model-picker .row[aria-pressed=true]:hover:not(:disabled){background:var(--ov-3)}
.model-picker .model-row:has(.row[aria-pressed=true]){border-radius:var(--r-2);background:var(--ov-2)}
.model-picker .model-row .row[aria-pressed=true]{background:transparent}
.panel .row.loose>svg{color:var(--warn)}
.panel .foot{flex:none;border-top:.5px solid var(--ov-3);padding:4px}
.panel .setting .value{flex:none;display:flex;align-items:center;gap:2px;color:var(--ink-2);font-size:12px}
.panel .setting .value svg{width:12px;height:12px;opacity:.5}
/* The chats: the rows of the tabs' list at the window's side, its tile, type and greys; no accent. */
.panel.chats{width:min(340px,calc(100vw - 16px))}
.panel.chats .list{display:flex;flex-direction:column;gap:2px;padding:2px 6px 6px}
.panel.chats .row.session{flex:none;min-height:44px;gap:8px;padding:6px 8px;border-radius:var(--r-4);color:var(--ink)}
.panel.chats .row.session.on{background:var(--ov-2);color:var(--fg);box-shadow:var(--hair-in)}
.panel.chats .ic{position:relative;flex:none;width:28px;height:28px;border-radius:var(--r-3);display:grid;place-items:center;background:var(--ov-2)}
.panel.chats .on .ic{background:var(--ov-3)}
.panel.chats .ic .harness{width:16px;height:16px}
.panel.chats .ic .d{position:absolute;top:-1px;right:-1px;width:6px;height:6px;border-radius:3px;background:var(--accent)}
.panel.chats .tx{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.panel.chats .n{font-size:13px;font-weight:500;line-height:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.panel.chats .u{font-size:11px;line-height:14px;color:var(--ink-2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.panel.chats .row.session:hover .u{color:var(--ink-2);opacity:1}
.panel .none{padding:12px 8px;color:var(--ink-3);font-size:12px;text-align:center}
@media (prefers-reduced-motion:reduce){#chat *, .panel, .panel *{animation:none!important;transition:none!important}}
`
