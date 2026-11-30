//! The chat's panels styles, installed with the React root.
export default `
/* The usage card, the one panel the chat draws: it opens from the ring and scrolls inside itself.
   Every choice is the window's own menu, never a panel. Its rows are one 28 pt line (radius --r-2
   inside the panel's --r-4 and its 4 pt inset); the pointer's hover is a grey fill, the
   keyboard's pick the accent, as in the system's menus. */
.panel{position:fixed;z-index:10;display:flex;flex-direction:column;width:320px;max-height:min(480px,calc(100vh - 120px));overflow:hidden;box-sizing:border-box;
  max-width:calc(100vw - 16px);font:13px/16px var(--ui-font,var(--ui-sys));
  animation:pop var(--t-move) var(--ease) both;user-select:none;-webkit-user-select:none}
.panel.card{display:block;overflow:auto;overscroll-behavior:contain}
@keyframes pop{from{opacity:0;transform:scale(.97)}}
.panel .list{flex:1;min-height:0;overflow-y:auto;padding:4px}
.panel .row{display:flex;align-items:center;gap:8px;width:100%;height:28px;padding:0 8px;border:0;border-radius:var(--r-2);background:transparent;text-align:left;
  font-size:13px;line-height:16px;color:var(--fg);transition:background-color var(--t-out) var(--ease),color var(--t-out) var(--ease)}
.panel .row:hover:not(:disabled){background:var(--ov-2);transition:none}
.panel .row:active:not(:disabled){background:var(--ov-3);transition:none}
.panel .row:is(:focus-visible,[data-active]){outline:0;background:var(--acc-sel);color:var(--on-sel);transition:none}
.panel .row:is(:focus-visible,[data-active]) :is(.side,svg){color:inherit}
.panel .row:disabled{color:var(--ink-3)}
.panel .row .name{flex:1 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.panel .row .side{flex:0 1 auto;max-width:45%;color:var(--ink-2);font-size:11px;line-height:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.panel .row .tick{flex:none;width:16px;height:16px;display:grid;place-items:center}
.panel .row>svg,.panel .row .tick svg{width:16px;height:16px}
.panel .none{margin:0;padding:6px 8px;color:var(--ink-2);text-align:center}

@media (prefers-reduced-motion:reduce){#chat *, .panel, .panel *{animation:none!important;transition:none!important}}
`
