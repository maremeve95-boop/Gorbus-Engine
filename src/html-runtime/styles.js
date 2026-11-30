export const HTML_RUNTIME_CSS = `
.ge-html-panel{position:absolute;inset:0;z-index:20;display:flex;flex-direction:column;background:#07090d;color:#d6dbe6;font:12px system-ui,sans-serif}
.ge-html-panel.hidden{display:none}
.ge-html-bar{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:6px 8px;background:#10141c;border-bottom:1px solid #232a38}
.ge-html-bar .ge-title{font-weight:650;max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ge-html-bar .ge-chip{padding:2px 7px;border-radius:999px;background:#1b2230;color:#9fb0cc;font-size:11px}
.ge-html-bar .ge-chip.run{background:#12341f;color:#6fe39a}.ge-html-bar .ge-chip.err{background:#3a1519;color:#ff8a94}.ge-html-bar .ge-chip.pause{background:#3b3114;color:#ffd166}
.ge-html-bar button,.ge-html-bar select{background:#1b2230;color:#e6ebf5;border:1px solid #2b3447;border-radius:6px;padding:4px 8px;font:inherit;cursor:pointer}
.ge-html-bar button:hover{background:#26304a}.ge-html-bar button:disabled{opacity:.45;cursor:default}
.ge-html-bar input[type=range]{width:72px}.ge-html-spacer{flex:1}
.ge-html-stage{position:relative;flex:1;min-height:0;display:grid;place-items:center;background:#000;overflow:hidden}
.ge-html-stage .ge-html-frame{width:100%;height:100%;border:0;background:#000;display:block}
.ge-html-stage.fixed .ge-html-frame{width:var(--ge-w);height:var(--ge-h);max-width:100%;max-height:100%}
.ge-html-empty{color:#7e8aa3;text-align:center;line-height:1.7;padding:24px}
.ge-html-empty button{margin-top:10px}
.ge-touch-overlay{position:absolute;inset:auto 0 0 0;height:190px;pointer-events:none;z-index:3}
.ge-touch-dpad{position:absolute;left:14px;bottom:14px;width:150px;height:150px;pointer-events:none}
.ge-touch-actions{position:absolute;right:14px;bottom:20px;display:grid;grid-template-columns:repeat(2,56px);gap:10px}
.ge-touch-btn{pointer-events:auto;touch-action:none;width:56px;height:56px;border-radius:50%;border:2px solid rgba(255,255,255,.35);background:rgba(20,26,40,.55);color:#fff;font:600 16px system-ui;user-select:none;-webkit-user-select:none}
.ge-touch-btn.active{background:rgba(111,140,255,.75)}
.ge-touch-dpad .ge-touch-btn{position:absolute;width:48px;height:48px}
.ge-pos-up{left:51px;top:0}.ge-pos-left{left:0;top:51px}.ge-pos-down{left:51px;bottom:0}.ge-pos-right{right:0;top:51px}
.ge-html-games{margin-top:8px;border-top:1px solid #232a38;padding-top:8px}
.ge-html-games h4{margin:0 0 6px;font-size:11px;letter-spacing:.08em;color:#8a93a6}
.ge-html-game{display:flex;align-items:center;gap:8px;padding:5px 6px;border-radius:6px;background:#141a26;margin-bottom:4px}
.ge-html-game.active{outline:1px solid #6f8cff}.ge-html-game strong{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.ge-html-game small{color:#8a93a6}
.ge-html-game button{background:#1f2738;border:1px solid #2b3447;color:#e6ebf5;border-radius:5px;padding:2px 7px;cursor:pointer;font:inherit}
.ge-html-games .ge-none{color:#7e8aa3;font-size:11px}
.ge-html-form{display:grid;gap:10px}.ge-html-form label{display:flex;gap:8px;align-items:center}.ge-html-form select,.ge-html-form input[type=text]{flex:1;padding:6px;border-radius:6px;border:1px solid #2b3447;background:#0e131c;color:#e6ebf5}
.ge-html-form .ge-note{color:#9aa6bd;font-size:11.5px;line-height:1.5}.ge-html-form .ge-warn{color:#ffb86b}
`;
