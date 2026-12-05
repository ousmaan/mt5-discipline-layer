"""Trading-terminal style manual signal UI. Self-contained, no external assets."""

from __future__ import annotations

HTML = r"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Signal Terminal — Terminal</title>
<style>
:root{
  color-scheme:dark;
  --bg:#0b0e11;          /* Binance base */
  --panel:#181a20;       /* Binance panel */
  --panel-2:#1e222d;     /* TradingView panel */
  --line:#2a2e39;        /* TradingView border */
  --text:#eaecef;        /* Binance text */
  --muted:#848e9c;       /* Binance muted */
  --dim:#5e6673;
  --blue:#2962ff;        /* TradingView dodger blue */
  --yellow:#f0b90b;      /* Binance accent */
  --green:#0ecb81;       /* Binance up */
  --red:#f6465d;         /* Binance down */
  --font:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;
  --mono:ui-monospace,SFMono-Regular,"SF Mono",Menlo,Consolas,monospace;
  --r:6px; --r-lg:10px; --shadow:0 6px 20px rgba(0,0,0,.28);
}
*{box-sizing:border-box}
html{overflow-x:hidden}
body{
  margin:0;min-height:100vh;overflow-x:hidden;overflow-y:auto;
  background:var(--bg);color:var(--text);font:12px/1.45 var(--font);
  -webkit-font-smoothing:antialiased;-webkit-tap-highlight-color:transparent
}
button,input,select{font:inherit;color:inherit}
.num{font-family:var(--mono);font-variant-numeric:tabular-nums}
.up{color:var(--green)!important}.down{color:var(--red)!important}

.app{min-height:100vh;display:flex;flex-direction:column;overflow:visible;max-width:100vw}

/* ---- top bar ---- */
.topbar{
  height:44px;flex:0 0 44px;background:var(--panel);border-bottom:1px solid var(--line);
  display:flex;align-items:center;justify-content:space-between;padding:0 12px;gap:10px;
  position:sticky;top:0;z-index:6;
}
.brand{display:flex;align-items:center;gap:8px;font-weight:700;letter-spacing:.06em;font-size:12px}
.brand .mark{
  width:22px;height:22px;display:grid;place-items:center;border-radius:var(--r);
  background:var(--blue);color:#fff;font-size:11px;font-weight:800;letter-spacing:0
}
.brand .sub{color:var(--dim);font-weight:500;letter-spacing:.08em;font-size:10px}
.right{display:flex;align-items:center;gap:6px}
.tag{
  display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 8px;border:1px solid var(--line);
  border-radius:var(--r);background:#0d1015;color:var(--muted);font-size:10px;font-weight:600;letter-spacing:.05em;transition:.15s
}
.tag b{color:var(--text)}
.dot{width:6px;height:6px;border-radius:50%;background:var(--dim)}
.dot.on{background:var(--green);box-shadow:0 0 6px rgba(14,203,129,.7)}
.dot.off{background:var(--red)}
.icon-btn{
  height:24px;width:28px;border:1px solid var(--line);background:#0d1015;border-radius:var(--r);
  color:var(--muted);cursor:pointer;font-size:12px;transition:.15s
}
.icon-btn:hover{color:var(--text);border-color:#3a4050}

/* ---- ticker tape ---- */
.tape{
  flex:0 0 28px;height:28px;background:#0d1015;border-bottom:1px solid var(--line);
  display:flex;align-items:center;gap:0;overflow-x:auto;white-space:nowrap;scrollbar-width:none
}
.tape::-webkit-scrollbar{display:none}
.tk{
  display:inline-flex;align-items:center;gap:8px;padding:0 14px;height:100%;
  border-right:1px solid var(--line);font-size:11px
}
.tk .s{color:var(--muted);font-weight:600;letter-spacing:.04em}
.tk .p{color:var(--text)}
.tk a{color:var(--blue)}

/* ---- settings drawer ---- */
.settings{
  background:var(--panel);border-bottom:1px solid var(--line);padding:10px 12px;
  display:grid;grid-template-columns:1fr;gap:8px
}
.settings label{display:block;color:var(--muted);font-size:10px;margin-bottom:4px;letter-spacing:.05em}
.settings input{width:100%;height:28px;background:#0b0e11;border:1px solid var(--line);border-radius:var(--r);padding:0 8px}
.pw{position:relative}
.pw input{padding-right:34px}
.eye{
  position:absolute;right:3px;top:50%;transform:translateY(-50%);width:26px;height:22px;
  border:0;background:transparent;color:var(--muted);cursor:pointer;font-size:12px;line-height:1
}
.eye:hover{color:var(--text)}

/* ---- workspace ---- */
.workspace{
  /* Mobile-first: one stacked column; wider layouts are added via min-width below. */
  flex:1;display:grid;grid-template-columns:1fr;
  gap:1px;background:var(--line);min-width:0;flex:1 0 auto
}
.panel{background:var(--panel);min-width:0;overflow:hidden;border-radius:var(--r-lg);box-shadow:var(--shadow)}
.panel-h{
  height:30px;display:flex;align-items:center;justify-content:space-between;padding:0 10px;
  border-bottom:1px solid var(--line);background:var(--panel-2);
  font-size:10px;font-weight:700;letter-spacing:.1em;color:var(--muted);text-transform:uppercase
}
.panel-h .aux{font-weight:500;letter-spacing:0;text-transform:none;color:var(--dim);font-size:10px}
.collapse{
  width:20px;height:20px;margin-left:6px;border:1px solid var(--line);background:#0d1015;
  border-radius:4px;color:var(--muted);cursor:pointer;font-size:13px;line-height:1;transition:.15s
}
.collapse:hover{color:var(--text);border-color:#3a4050}
.watch-panel.collapsed #watch{display:none}
.watch-panel.collapsed .panel-h{border-bottom:0}
.panel-b{padding:12px}

/* market watch */
.watch-row{
  display:grid;grid-template-columns:1fr auto auto;align-items:center;gap:8px;
  padding:7px 10px;border-bottom:1px solid rgba(42,46,57,.6);cursor:pointer;height:33px;transition:background .15s
}
.watch-row:hover{background:#20242e}
.watch-row.sel{background:#1b2638;box-shadow:inset 2px 0 0 var(--blue)}
.watch-row .sym{font-weight:700;font-size:11px;color:var(--text);letter-spacing:.03em}
.watch-row .bid,.watch-row .ask{font-family:var(--mono);font-size:11px;text-align:right;min-width:56px}
.watch-row .bid{color:var(--green)}
.watch-row .ask{color:var(--red)}

/* order ticket */
.ticket{max-width:460px}
.field{margin-bottom:10px}
.field label{display:block;color:var(--muted);font-size:10px;margin-bottom:4px;letter-spacing:.05em;text-transform:uppercase}
input,select{
  width:100%;height:36px;background:#0b0e11;border:1px solid var(--line);border-radius:var(--r);
  padding:0 8px;font-family:var(--mono);font-size:16px;outline:none
}
input:focus,select:focus{border-color:var(--blue)}
select{font-family:var(--font)}
.row2{display:grid;grid-template-columns:1fr;gap:10px}
.seg{display:grid;grid-template-columns:1fr 1fr;gap:3px;background:#0d1015;border:1px solid var(--line);border-radius:var(--r);padding:2px}
.seg label{
  margin:0;height:32px;display:flex;align-items:center;justify-content:center;border-radius:4px;
  color:var(--muted);font-size:11px;font-weight:700;letter-spacing:.05em;cursor:pointer
}
.seg input{display:none}
.seg label:has(input[value="buy"]):has(input:checked){background:var(--green);color:#05150e}
.seg label:has(input[value="sell"]):has(input:checked){background:var(--red);color:#20060a}
.seg.plain label:has(input:checked){background:var(--panel-2);color:var(--text);box-shadow:inset 0 0 0 1px var(--line)}
.hint{font-family:var(--mono);font-size:10px;color:var(--muted);min-height:15px;margin:-2px 0 8px;line-height:1.5}
.submit{
  width:100%;height:42px;border:0;border-radius:var(--r);cursor:pointer;color:#06150e;
  background:var(--green);font-weight:800;letter-spacing:.08em;font-size:12px
}
.submit.sell{background:var(--red);color:#20060a}
.submit:hover{filter:brightness(1.08)}
.submit:active{transform:translateY(1px)}
.status-line{color:var(--muted);font-size:10px;min-height:14px;margin-top:7px;font-family:var(--mono)}

/* account rail */
.stat{padding:8px 10px;border-bottom:1px solid rgba(42,46,57,.6)}
.stat .k{color:var(--muted);font-size:10px;letter-spacing:.06em;text-transform:uppercase}
.stat .v{font-family:var(--mono);font-size:17px;font-variant-numeric:tabular-nums;margin-top:2px}
.stat .s{color:var(--dim);font-size:10px;font-family:var(--mono);margin-top:1px}
.kv{display:flex;justify-content:space-between;padding:4px 0;color:var(--muted);font-size:11px}
.kv b{color:var(--text);font-family:var(--mono);font-weight:500}
.risk-box{margin:8px 10px;padding:8px;border:1px solid var(--line);background:#0d1015;border-radius:var(--r)}
.risk-box .t{color:var(--yellow);font-size:10px;letter-spacing:.08em;font-weight:700;margin-bottom:5px}

/* chart panel */
.chart-panel{grid-column:1/-1;display:flex;flex-direction:column;min-height:0}
.tf-row{display:flex;gap:5px;flex-wrap:wrap;padding:6px 10px;border-bottom:1px solid var(--line)}
.tf{
  height:24px;min-width:34px;padding:0 8px;border:1px solid var(--line);background:#0d1015;
  border-radius:var(--r);color:var(--muted);font-size:10px;font-weight:700;cursor:pointer;transition:.15s
}
.tf:hover{color:var(--text);border-color:#3a4050}
.tf.active{color:#fff;background:var(--blue);border-color:var(--blue)}
.chart-wrap{position:relative;width:100%;height:250px;min-height:180px}
.chart-msg{position:absolute;inset:0;display:grid;place-items:center;color:var(--dim);font-size:11px}

/* bottom tables */
.bottom{
  background:var(--panel);border-top:1px solid var(--line);display:flex;flex-direction:column;
  flex:0 0 auto;min-width:0;max-width:100%;overflow:visible
}
.tabs{display:flex;align-items:center;gap:0;border-bottom:1px solid var(--line);background:var(--panel-2);height:30px}
.tab{
  height:100%;padding:0 14px;display:flex;align-items:center;border-right:1px solid var(--line);
  color:var(--muted);font-size:10px;font-weight:700;letter-spacing:.08em;cursor:pointer;text-transform:uppercase
}
.tab.active{color:var(--text);background:var(--panel);box-shadow:inset 0 -2px 0 var(--blue)}
.tables{flex:1;overflow-x:auto;overflow-y:visible;min-width:0;max-width:100%;-webkit-overflow-scrolling:touch}
table{width:100%;min-width:520px;border-collapse:collapse;font-size:11px}
th{
  position:sticky;top:0;background:#14171e;color:var(--dim);font-size:9px;letter-spacing:.08em;
  text-transform:uppercase;font-weight:600;text-align:left;padding:6px 10px;border-bottom:1px solid var(--line);z-index:1
}
td{padding:5px 10px;border-bottom:1px solid rgba(42,46,57,.5);font-family:var(--mono);font-variant-numeric:tabular-nums;color:#c8cfdb}
td.txt{font-family:var(--font)}
.badge{display:inline-block;padding:1px 6px;border-radius:4px;font-size:9px;font-weight:700;letter-spacing:.05em}
.b-buy{background:rgba(14,203,129,.14);color:var(--green)}
.b-sell{background:rgba(246,70,93,.14);color:var(--red)}
.b-ok{background:rgba(14,203,129,.14);color:var(--green)}
.b-wait{background:rgba(240,185,11,.14);color:var(--yellow)}
.b-bad{background:rgba(246,70,93,.14);color:var(--red)}
.b-neutral{background:rgba(132,142,156,.14);color:var(--muted)}
.empty{padding:22px;color:var(--dim);text-align:center;font-family:var(--font)}

.toast{
  position:fixed;right:12px;bottom:12px;z-index:20;max-width:340px;background:var(--panel-2);
  border:1px solid var(--line);border-left:3px solid var(--blue);border-radius:var(--r);padding:9px 12px;
  font-size:11px;box-shadow:0 8px 24px rgba(0,0,0,.5);opacity:0;transform:translateY(8px);
  pointer-events:none;transition:.16s
}
.toast.show{opacity:1;transform:translateY(0)}
.toast.err{border-left-color:var(--red)}
.toast.ok{border-left-color:var(--green)}

/* Base (phone) is already the single-column layout above. Enhancements only grow. */
@media(min-width:640px){
  .settings{grid-template-columns:1.6fr 1fr .8fr}
  .row2{grid-template-columns:1fr 1fr}
  .workspace{grid-template-columns:150px 1fr}
  .account{grid-column:1/-1}
}
@media(min-width:1000px){
  .workspace{grid-template-columns:190px minmax(300px,1fr) 260px}
  .account{grid-column:auto}
  input,select{height:30px;font-size:12px}
  .seg label{height:26px}
  .submit{height:34px}
}
@media(max-width:639px){
  .brand .sub{display:none}
  .tape{height:26px;flex-basis:26px}
  .chart-wrap{height:210px}
  .topbar{height:auto;min-height:44px;flex-wrap:wrap;padding:6px 10px;gap:6px}
  .right{flex-wrap:wrap;justify-content:flex-end}
}
</style>
</head>
<body>
<div class="app">
  <header class="topbar">
    <div class="brand"><span class="mark">S</span>SIGNAL//TUNNEL <span class="sub">MANUAL EXECUTION TERMINAL</span></div>
    <div class="right">
      <span class="tag"><span class="dot" id="dot"></span><span id="conn">CONNECTING</span></span>
      <span class="tag">MODE <b id="mode">—</b></span>
      <button class="tag" id="setToken" hidden style="cursor:pointer;color:var(--yellow)">SET TOKEN</button>
      <button class="icon-btn" id="gear" title="Connection settings">⚙</button>
    </div>
  </header>

  <div class="tape" id="tape"></div>

  <div class="settings" id="settings" hidden>
    <div><label>API BASE URL</label><input id="base" /></div>
    <div><label>INGEST TOKEN</label>
      <div class="pw"><input id="token" type="password" /><button class="eye" id="eye" type="button">👁</button></div>
    </div>
    <div><label>TRADER ID</label><input id="trader" value="operator" /></div>
  </div>

  <main class="workspace">
    <aside class="panel watch-panel" id="watchPanel">
      <div class="panel-h">Market Watch <span class="aux" id="watchCount">—</span>
        <button class="collapse" id="watchToggle" title="Collapse / expand Market Watch">−</button>
      </div>
      <div id="watch"></div>
    </aside>

    <section class="panel">
      <div class="panel-h">Order Ticket <span class="aux" id="ticketSym">EURUSD</span></div>
      <div class="panel-b ticket">
        <div class="row2">
          <div class="field"><label>Symbol</label><select id="symbol">
            <option>EURUSD</option><option>USDJPY</option><option>XAUUSD</option><option>NDX100</option>
          </select></div>
          <div class="field"><label>Order type</label><select id="otype">
            <option value="market">Market</option><option value="limit">Limit</option>
            <option value="stop">Stop</option><option value="stop_limit">Stop limit</option>
          </select></div>
        </div>
        <div class="field"><label>Direction</label>
          <div class="seg">
            <label><input type="radio" name="side" value="buy" checked><span>BUY / LONG</span></label>
            <label><input type="radio" name="side" value="sell"><span>SELL / SHORT</span></label>
          </div>
        </div>
        <div class="row2">
          <div class="field"><label>Volume (lots)</label><input id="volume" value="0.01" type="number" step="0.01" min="0.01" /></div>
          <div class="field" id="priceField" hidden><label>Entry price</label><input id="price" type="number" step="0.00001" /></div>
        </div>
        <div class="field"><label>Stop loss</label>
          <div class="seg plain">
            <label><input type="radio" name="slmode" value="usd" checked><span>USD</span></label>
            <label><input type="radio" name="slmode" value="price"><span>Price</span></label>
          </div>
        </div>
        <div class="row2">
          <div class="field" id="slPriceField"><label>SL price</label><input id="sl" type="number" step="0.00001" placeholder="—" /></div>
          <div class="field" id="slUsdField" hidden><label>Risk (USD)</label><input id="slUsd" type="number" step="0.01" min="0.01" placeholder="1.00" /></div>
        </div>
        <div class="field"><label>Take profit</label>
          <div class="seg plain">
            <label><input type="radio" name="tpmode" value="usd" checked><span>USD</span></label>
            <label><input type="radio" name="tpmode" value="price"><span>Price</span></label>
          </div>
        </div>
        <div class="row2">
          <div class="field" id="tpPriceField"><label>TP price</label><input id="tp" type="number" step="0.00001" placeholder="—" /></div>
          <div class="field" id="tpUsdField" hidden><label>Reward (USD)</label><input id="tpUsd" type="number" step="0.01" min="0.01" placeholder="1.00" /></div>
        </div>
        <div style="margin:-2px 0 8px"><span class="badge b-neutral" id="rrChip">Min R:R = 1:1.5</span></div>
        <div class="hint" id="preview"></div>
        <button class="submit" id="send">SEND BUY SIGNAL</button>
        <div class="status-line" id="result"></div>
      </div>
    </section>

    <aside class="panel account">
      <div class="panel-h">Account <span class="aux" id="accMeta">—</span></div>
      <div class="stat"><div class="k">Balance</div><div class="v" id="balance">—</div><div class="s" id="login">—</div></div>
      <div class="stat"><div class="k">Equity</div><div class="v" id="equity">—</div><div class="s" id="marginInfo">—</div></div>
      <div class="stat"><div class="k">Unrealized P&L</div><div class="v" id="upnl">—</div><div class="s" id="posInfo">—</div></div>
      <div class="risk-box">
        <div class="t">RISK STATE</div>
        <div class="kv"><span>Daily realized P&L</span><b id="rDaily">—</b></div>
        <div class="kv"><span>Loss streak / wins</span><b id="rStreak">—</b></div>
        <div class="kv"><span>Cooldown</span><b id="rCooldown">—</b></div>
        <div class="kv"><span>Multiplier</span><b id="rMult">—</b></div>
        <div class="t" style="margin-top:9px">ACTIVE LIMITS</div>
        <div class="kv"><span>Risk / trade</span><b id="pRisk">—</b></div>
        <div class="kv"><span>Max lots / trade</span><b id="pLots">—</b></div>
        <div class="kv"><span>Max exposure</span><b id="pExposure">—</b></div>
        <div class="kv"><span>Max concurrent</span><b id="pConcurrent">—</b></div>
        <div class="kv"><span>Daily loss limit</span><b id="pDailyLoss">—</b></div>
        <div class="kv"><span>Min R:R</span><b id="pRR">—</b></div>
        <div class="kv"><span>Stop loss</span><b id="pSL">—</b></div>
        <div class="kv"><span>Symbols</span><b id="pSymbols">—</b></div>
      </div>
      <div class="stat"><div class="k">Last sync</div><div class="s" id="updated" style="margin-top:4px">—</div></div>
    </aside>

    <section class="panel chart-panel" id="chartPanel">
      <div class="panel-h">
        <span>Chart <span class="aux" id="chartSym">EURUSD</span></span>
        <span class="aux" id="countdown" style="color:var(--yellow);font-family:var(--mono)">--:--</span>
      </div>
      <div class="tf-row" id="tfRow">
        <button class="tf" data-tf="3m">3m</button>
        <button class="tf active" data-tf="5m">5m</button>
        <button class="tf" data-tf="15m">15m</button>
        <button class="tf" data-tf="1h">1h</button>
        <button class="tf" data-tf="4h">4h</button>
        <button class="tf" data-tf="1d">1d</button>
      </div>
      <div class="chart-wrap" id="chartWrap"></div>
    </section>
  </main>

  <section class="bottom">
    <div class="tabs">
      <div class="tab active" data-tab="pos">Positions</div>
      <div class="tab" data-tab="sig">Signal Feed</div>
      <div class="tab" data-tab="ord">Pending Orders</div>
      <div class="tab" data-tab="hist">History</div>
      <div class="panel-h" style="flex:1;border:0;background:transparent;justify-content:flex-end" id="feedMeta">—</div>
    </div>
    <div class="tables">
      <div id="tab-pos">
        <table><thead><tr><th>Ticket</th><th>Symbol</th><th>Side</th><th>Lots</th><th>Entry</th><th>SL</th><th>TP</th><th>P&L</th></tr></thead><tbody id="posRows"></tbody></table>
      </div>
      <div id="tab-sig" hidden>
        <table><thead><tr><th>Time</th><th>Signal</th><th>Symbol</th><th>Lots</th><th>Status</th><th>Decision</th><th>Ticket</th></tr></thead><tbody id="sigRows"></tbody></table>
      </div>
      <div id="tab-ord" hidden>
        <table><thead><tr><th>Order</th><th>Symbol</th><th>Side</th><th>Lots</th><th>Price</th><th>SL</th><th>TP</th></tr></thead><tbody id="ordRows"></tbody></table>
      </div>
      <div id="tab-hist" hidden>
        <table><thead><tr><th>Time</th><th>Ticket</th><th>Symbol</th><th>Lots</th><th>Profit</th><th>Commission</th><th>Swap</th><th>Net</th></tr></thead><tbody id="histRows"></tbody></table>
      </div>
    </div>
  </section>
</div>
<div class="toast" id="toast"></div>

<script src="/static/lightweight-charts.js"></script>
<script>
const $ = id => document.getElementById(id);
const num = id => { const v = $(id).value.trim(); return v === '' ? null : Number(v); };
$('base').value = localStorage.getItem('st.base') || location.origin;
$('token').value = localStorage.getItem('st.token') || '';
let account = null, signals = [], connected = false, tokenMissing = false, settingsAutoOpened = false;

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const base = () => { const b = $('base').value.trim().replace(/\/$/,''); localStorage.setItem('st.base', b); return b; };
const headers = () => ({'Content-Type':'application/json','Authorization':'Bearer ' + $('token').value.trim()});
const money = v => v == null ? '—' : (Math.abs(v)>=1000 ? '$'+Number(v).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}) : '$'+Number(v).toFixed(2));
const cls = v => v>0?'up':(v<0?'down':'');
function toast(msg, kind='ok'){
  const t=$('toast'); t.textContent=msg; t.className='toast show '+kind;
  clearTimeout(t._t); t._t=setTimeout(()=>t.className='toast',4000);
}
async function api(path, opts={}){
  const r = await fetch(base()+path,{headers:headers(),...opts});
  const d = await r.json().catch(()=>({}));
  if(!r.ok){ const e=new Error(d.detail||('HTTP '+r.status)); e.status=r.status; throw e; }
  return d;
}
const badge = s => {
  const m={filled:'b-ok',already_present:'b-ok',dry_run:'b-ok',rejected:'b-bad',dead:'b-bad',pending:'b-neutral',processing:'b-wait',retry:'b-wait'};
  return `<span class="badge ${m[s]||'b-neutral'}">${esc(s)}</span>`;
};

function priceFromUsd(kind){
  const mode=document.querySelector(`input[name="${kind}mode"]:checked`).value;
  if(mode==='price') return num(kind);
  const usd=num(kind+'Usd'); if(!usd||usd<=0) return null;
  const spec=account?.symbols?.[$('symbol').value];
  if(!spec||!spec.usd_per_price_unit) return null;
  const vol=Number($('volume').value); if(!vol||vol<=0) return null;
  const distance=usd/(spec.usd_per_price_unit*vol);
  const pending=$('otype').value!=='market';
  const side=document.querySelector('input[name="side"]:checked').value;
  const entry=pending?num('price'):(side==='buy'?spec.ask:spec.bid);
  if(!entry) return null;
  const adverse=kind==='sl';
  return Number(((side==='buy')===adverse?entry-distance:entry+distance).toFixed(spec.digits??5));
}
const slPrice=()=>priceFromUsd('sl'), tpPrice=()=>priceFromUsd('tp');

function syncForm(){
  const pending=$('otype').value!=='market';
  $('priceField').hidden=!pending;
  if(!pending) $('price').value='';
  for(const k of ['sl','tp']){
    const mode=document.querySelector(`input[name="${k}mode"]:checked`).value;
    $(k+'PriceField').hidden=mode==='usd'; $(k+'UsdField').hidden=mode!=='usd';
  }
  const sl=slPrice(), tp=tpPrice();
  const sm=document.querySelector('input[name="slmode"]:checked').value;
  const tm=document.querySelector('input[name="tpmode"]:checked').value;
  const side=document.querySelector('input[name="side"]:checked').value;
  const notes=[];
  if(sm==='usd') notes.push(sl===null?'SL: —':`SL ${sl} / ${num('slUsd')} USD`);
  if(tm==='usd') notes.push(tp===null?'TP: —':`TP ${tp} / ${num('tpUsd')} USD`);
  if(sl!==null&&tp!==null){
    if(side==='buy'&&sl>=tp) notes.push('! SL must be below TP');
    if(side==='sell'&&sl<=tp) notes.push('! SL must be above TP');
  }
  $('preview').textContent=notes.join('   ·   ');
  const btn=$('send'); btn.textContent=(side==='buy'?'SEND BUY SIGNAL':'SEND SELL SIGNAL');
  btn.classList.toggle('sell',side==='sell');
  $('ticketSym').textContent=$('symbol').value;
}

['otype','symbol','volume','slUsd','sl','tpUsd','tp','price'].forEach(id=>$(id).addEventListener('input',syncForm));
document.querySelectorAll('input[name="slmode"],input[name="tpmode"],input[name="side"]').forEach(el=>el.addEventListener('change',syncForm));
$('symbol').addEventListener('change',syncForm);

function renderWatch(){
  const syms=account?.symbols||{};
  const names=Object.keys(syms);
  $('watchCount').textContent=names.length+' symbols';
  $('watch').innerHTML=names.map(n=>{
    const s=syms[n], sel=n===$('symbol').value;
    return `<div class="watch-row ${sel?'sel':''}" data-sym="${n}">
      <span class="sym">${esc(n)}</span><span class="bid">${esc(s.bid)}</span><span class="ask">${esc(s.ask)}</span></div>`;
  }).join('')||'<div class="empty">Waiting for market data</div>';
  document.querySelectorAll('.watch-row').forEach(r=>r.onclick=()=>{
    $('symbol').value=r.dataset.sym; syncForm(); renderWatch();
  });
  $('tape').innerHTML=names.map(n=>{
    const s=syms[n];
    return `<span class="tk"><span class="s">${esc(n)}</span><span class="bid">${esc(s.bid)}</span><span class="ask">${esc(s.ask)}</span></span>`;
  }).join('');
}

function renderAccount(){
  $('balance').textContent=money(account.balance);
  $('equity').textContent=money(account.equity);
  const u=account.unrealized_pnl; $('upnl').textContent=money(u); $('upnl').className='v '+cls(u);
  $('login').textContent=account.login+' · '+account.currency;
  $('marginInfo').textContent='margin '+money(account.margin)+' · free '+money(account.free_margin);
  $('posInfo').textContent=account.open_positions+' positions · '+account.gross_lots+' lots';
  $('accMeta').textContent=account.server||'';
  $('mode').textContent=(account.mode||'').toUpperCase();
  $('updated').textContent='snapshot '+new Date(account.captured_at).toLocaleTimeString();
  const r=account.risk||{};
  const p=account.policy||{};
  $('rMult').textContent=p.use_risk_multiplier?('×'+(r.risk_multiplier??1)):'OFF';
  $('rStreak').textContent=(r.consecutive_losses??0)+' / '+(r.consecutive_wins??0);
  const dr=account.daily_realized_pnl??0;
  $('rDaily').textContent=money(dr); $('rDaily').className=cls(dr);
  $('rCooldown').textContent=r.cooldown_until?new Date(r.cooldown_until).toLocaleTimeString():'none';
  $('pRisk').textContent='$'+(p.max_risk_per_trade_usd??'—');
  $('pLots').textContent=(p.max_lots_per_trade??'—')+' lots';
  $('pExposure').textContent=(p.max_total_lots??'—')+' lots';
  $('pConcurrent').textContent=p.max_concurrent_trades??'—';
  $('pDailyLoss').textContent='$'+(p.max_daily_loss_usd??'—');
  $('pRR').textContent='1:'+(p.min_rr||0);
  $('pSL').textContent=p.require_sl?'REQUIRED':'optional';
  $('pSymbols').textContent=(p.allowed_symbols||[]).join(', ');
  $('rrChip').textContent='Min R:R = 1:'+(p.min_rr||0);
  $('posRows').innerHTML=(account.positions||[]).map(p=>`<tr>
    <td>${esc(p.ticket)}</td><td class="txt">${esc(p.symbol)}</td>
    <td><span class="badge ${p.side==='buy'?'b-buy':'b-sell'}">${esc(p.side)}</span></td>
    <td>${esc(p.volume)}</td><td>${esc(p.price_open)}</td><td>${esc(p.sl)}</td><td>${esc(p.tp)}</td>
    <td class="${cls(p.profit)}">${money(p.profit)}</td></tr>`).join('')||'<tr><td colspan="8" class="empty">No open positions</td></tr>';
  $('ordRows').innerHTML=(account.orders||[]).map(o=>`<tr>
    <td>${esc(o.ticket)}</td><td class="txt">${esc(o.symbol)}</td><td>${esc(o.side)}</td>
    <td>${esc(o.volume)}</td><td>${esc(o.price_open)}</td><td>${esc(o.sl)}</td><td>${esc(o.tp)}</td></tr>`).join('')
    ||'<tr><td colspan="7" class="empty">No pending orders</td></tr>';
  $('histRows').innerHTML=(account.closed_trades||[]).map(d=>`<tr>
    <td>${esc(String(d.time).slice(5,19).replace('T',' '))}</td><td>${esc(d.ticket)}</td>
    <td class="txt">${esc(d.symbol)}</td><td>${esc(d.volume)}</td>
    <td class="${cls(d.profit)}">${money(d.profit)}</td><td>${money(d.commission)}</td>
    <td>${money(d.swap)}</td><td class="${cls(d.net)}">${money(d.net)}</td></tr>`).join('')
    ||'<tr><td colspan="8" class="empty">No closed trades in the last 7 days</td></tr>';
  $('feedMeta').textContent=account.open_positions+' positions · '+account.pending_orders+' orders';
}

function renderSignals(){
  $('sigRows').innerHTML=signals.map(x=>`<tr>
    <td>${esc(String(x.received_at).slice(11,19))}</td><td>${esc(String(x.signal_id).slice(0,8))}</td>
    <td class="txt">${esc(x.symbol)}</td><td>${esc(x.volume)}</td><td>${badge(x.status)}</td>
    <td class="txt">${esc(x.decision||'—')}</td><td>${esc(x.ticket||'—')}</td></tr>`).join('')
    ||'<tr><td colspan="7" class="empty">No signals yet</td></tr>';
}

async function refreshAccount(){
  try{
    account=await api('/v1/account'); connected=true; tokenMissing=false;
    $('setToken').hidden=true;
    renderAccount(); renderWatch(); syncForm();
  }catch(e){
    connected=false; tokenMissing=e.status===401;
    $('setToken').hidden=!tokenMissing;
    if(tokenMissing){
      $('updated').textContent='token required — enter it in settings';
      if(!settingsAutoOpened){ $('settings').hidden=false; settingsAutoOpened=true; }
    } else $('updated').textContent='offline — worker/server down';
  }
  $('dot').className='dot '+(connected?'on':'off');
  $('conn').textContent=connected?'CONNECTED':(tokenMissing?'TOKEN REQUIRED':'DISCONNECTED');
}
async function refreshSignals(){
  try{ signals=await api('/v1/signals?limit=15'); renderSignals(); }catch(e){}
}

document.querySelectorAll('.tab').forEach(t=>t.onclick=()=>{
  document.querySelectorAll('.tab').forEach(x=>x.classList.remove('active'));
  t.classList.add('active');
  ['pos','sig','ord','hist'].forEach(k=>$('tab-'+k).hidden=(k!==t.dataset.tab));
});
$('gear').onclick=()=>{ $('settings').hidden=!$('settings').hidden; };
$('setToken').onclick=()=>{ $('settings').hidden=false; $('token').focus(); };
$('eye').onclick=()=>{
  const t=$('token');
  const show=t.type==='password';
  t.type=show?'text':'password';
  $('eye').textContent=show?'🙈':'👁';
};
$('token').addEventListener('blur',()=>{ $('token').type='password'; $('eye').textContent='👁'; });

function setWatch(collapsed){
  $('watchPanel').classList.toggle('collapsed', collapsed);
  $('watchToggle').textContent=collapsed?'+':'−';
  localStorage.setItem('st.watch', collapsed?'1':'0');
}
$('watchToggle').onclick=()=>setWatch(!$('watchPanel').classList.contains('collapsed'));
setWatch(localStorage.getItem('st.watch')!==null
  ? localStorage.getItem('st.watch')==='1'
  : window.innerWidth<640);

$('send').onclick=async()=>{
  localStorage.setItem('st.token',$('token').value.trim());
  const otype=$('otype').value, side=document.querySelector('input[name="side"]:checked').value;
  const sm=document.querySelector('input[name="slmode"]:checked').value;
  const tm=document.querySelector('input[name="tpmode"]:checked').value;
  const body={
    source:'terminal-a', trader_id:$('trader').value.trim()||'operator',
    symbol:$('symbol').value, side, order_type:otype, volume:Number($('volume').value),
    comment:'terminal'
  };
  if(otype!=='market') body.price=num('price');
  if(otype==='stop_limit') body.stoplimit=num('price');
  const sl=slPrice(), tp=tpPrice();
  if((sm==='usd'&&sl===null&&num('slUsd'))||(tm==='usd'&&tp===null&&num('tpUsd'))){
    toast('USD conversion unavailable — waiting for market data','err'); return;
  }
  if(sl!==null) body.sl=sl;
  if(tp!==null) body.tp=tp;
  $('result').textContent='queuing…';
  try{
    const r=await api('/v1/signals',{method:'POST',body:JSON.stringify(body)});
    $('result').textContent='queued '+r.signal_id.slice(0,8);
    toast('Signal queued '+r.signal_id.slice(0,8),'ok');
    let n=0;
    const timer=setInterval(async()=>{
      n++;
      try{
        const s=await api('/v1/signals/'+encodeURIComponent(r.signal_id));
        $('result').textContent=s.status+' · '+(s.decision_reason||'')+(s.ticket?' · #'+s.ticket:'');
        refreshSignals();
        if(!['pending','processing','retry'].includes(s.status)||n>25) clearInterval(timer);
      }catch(e){ if(n>25) clearInterval(timer); }
    },1200);
  }catch(e){ $('result').textContent='ERROR '+e.message; toast(e.message,'err'); }
};

let chart=null, candleSeries=null, volumeSeries=null, chartTF='5m', chartOffset=0, chartInterval=300;

function initChart(){
  if(typeof LightweightCharts==='undefined'){
    $('chartWrap').innerHTML='<div class="chart-msg">Chart library unavailable</div>'; return;
  }
  chart=LightweightCharts.createChart($('chartWrap'),{
    layout:{background:{color:'#181a20'},textColor:'#848e9c',fontFamily:'system-ui,sans-serif',fontSize:10},
    grid:{vertLines:{color:'#232837'},horzLines:{color:'#232837'}},
    crosshair:{mode:LightweightCharts.CrosshairMode.Normal,
      vertLine:{color:'#5e6673',labelBackgroundColor:'#2962ff'},
      horzLine:{color:'#5e6673',labelBackgroundColor:'#2962ff'}},
    rightPriceScale:{borderColor:'#2a2e39',scaleMargins:{top:0.08,bottom:0.22}},
    timeScale:{borderColor:'#2a2e39',timeVisible:true,secondsVisible:false},
    width:$('chartWrap').clientWidth, height:$('chartWrap').clientHeight
  });
  candleSeries=chart.addCandlestickSeries({
    upColor:'#0ecb81',downColor:'#f6465d',borderVisible:false,
    wickUpColor:'#0ecb81',wickDownColor:'#f6465d'
  });
  volumeSeries=chart.addHistogramSeries({
    priceScaleId:'',priceFormat:{type:'volume'},priceScale:{scaleMargins:{top:0.82,bottom:0}}
  });
  if(window.ResizeObserver){
    new ResizeObserver(()=>{ if(chart) chart.applyOptions({
      width:$('chartWrap').clientWidth, height:$('chartWrap').clientHeight
    }); }).observe($('chartWrap'));
  }
}

async function loadChart(){
  if(!chart) return;
  try{
    const d=await api('/v1/chart?symbol='+encodeURIComponent($('symbol').value)+'&timeframe='+chartTF);
    chartInterval=d.interval_seconds;
    chartOffset=d.server_time-Date.now()/1000;
    candleSeries.setData(d.candles.map(c=>({time:c.time,open:c.open,high:c.high,low:c.low,close:c.close})));
    volumeSeries.setData(d.candles.map(c=>({
      time:c.time,value:c.volume,color:c.close>=c.open?'rgba(14,203,129,.35)':'rgba(246,70,93,.35)'
    })));
    chart.timeScale().fitContent();
    $('chartSym').textContent=d.symbol+' · '+d.timeframe;
    updateCountdown();
  }catch(e){ $('chartSym').textContent='chart offline'; }
}

function updateCountdown(){
  if(!chartInterval) return;
  const broker=Date.now()/1000+chartOffset;
  const left=chartInterval-(Math.floor(broker)%chartInterval);
  const h=Math.floor(left/3600), m=Math.floor((left%3600)/60), s=Math.floor(left%60);
  const pad=n=>String(n).padStart(2,'0');
  $('countdown').textContent=h>0?`${pad(h)}:${pad(m)}:${pad(s)}`:`${pad(m)}:${pad(s)}`;
}

document.querySelectorAll('.tf').forEach(b=>b.onclick=()=>{
  chartTF=b.dataset.tf;
  document.querySelectorAll('.tf').forEach(x=>x.classList.toggle('active',x===b));
  loadChart();
});
$('symbol').addEventListener('change',loadChart);

initChart(); loadChart();
setInterval(loadChart,15000);
setInterval(updateCountdown,1000);

syncForm(); refreshAccount(); refreshSignals();
setInterval(refreshAccount,5000);
setInterval(refreshSignals,5000);
</script>
</body>
</html>
"""
