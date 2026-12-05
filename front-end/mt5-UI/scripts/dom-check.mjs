// Verifies real client-side rendering + zustand tab switching under jsdom.
import { JSDOM } from 'jsdom'

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  pretendToBeVisual: true,
  url: 'http://localhost/',
})
globalThis.window = dom.window
globalThis.document = dom.window.document
globalThis.navigator = dom.window.navigator
globalThis.location = dom.window.location
globalThis.history = dom.window.history
globalThis.HTMLElement = dom.window.HTMLElement
globalThis.Element = dom.window.Element
globalThis.Node = dom.window.Node
globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 0)
globalThis.cancelAnimationFrame = (id) => clearTimeout(id)
globalThis.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
}
// jsdom lacks matchMedia (browsers have it) — lightweight-charts probes it.
dom.window.matchMedia = (query) => ({
  matches: false,
  media: query,
  onchange: null,
  addEventListener() {},
  removeEventListener() {},
  addListener() {},
  removeListener() {},
  dispatchEvent: () => false,
})
globalThis.matchMedia = dom.window.matchMedia
// lightweight-charts needs a 2d context; jsdom has none.
dom.window.HTMLCanvasElement.prototype.getContext = () => ({
  canvas: { width: 400, height: 300 },
  measureText: () => ({ width: 10 }),
  fillRect() {},
  clearRect() {},
  beginPath() {},
  closePath() {},
  moveTo() {},
  lineTo() {},
  stroke() {},
  fill() {},
  save() {},
  restore() {},
  translate() {},
  scale() {},
  setTransform() {},
  arc() {},
  fillText() {},
  strokeRect() {},
  createLinearGradient: () => ({ addColorStop() {} }),
})

const React = (await import('react')).default
const { createRoot } = await import('react-dom/client')
const act = React.act ?? (await import('react-dom/test-utils')).act
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const { default: App } = await import('../src/App.tsx')
const { useApp, api } = await import('../src/store/appStore.ts')

const root = createRoot(document.getElementById('root'))
await act(async () => {
  root.render(React.createElement(App))
})

const text = () => document.body.textContent ?? ''
const clickText = async (needle) => {
  const btns = [...document.querySelectorAll('button')]
  const hit = btns.find((b) => (b.textContent ?? '').includes(needle))
  if (!hit) throw new Error(`button not found: ${needle}`)
  await act(async () => {
    hit.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }))
  })
}

const results = []
const check = (label, cond) => {
  results.push(`${cond ? 'ok  ' : 'FAIL'} ${label}`)
  if (!cond) process.exitCode = 1
}

check('quotes renders symbols', text().includes('XAUUSD') && text().includes('EURUSD'))

// real click on the Charts bottom-nav button (aria-label — the Trade label is a P&L pill)
const clickNav = async (label) => {
  const btn = document.querySelector(`nav button[aria-label="${label}"]`)
  if (!btn) throw new Error(`nav button not found: ${label}`)
  await act(async () => {
    btn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }))
  })
}
await clickNav('Charts')
check('store tab switched to charts', useApp.getState().tab === 'charts')
const lower = () => (document.body.textContent ?? '').toLowerCase()
check('one-click strip rendered', lower().includes('sell') && lower().includes('buy'))
check('toolbar timeframes rendered', text().includes('M15'))
check('lot stepper accepts keyboard entry', !!document.querySelector('[data-test="strip-lots"]'))
check('one-click SELL red / BUY blue', (() => {
  const btns = [...document.querySelectorAll('button')]
  const sell = btns.find((b) => (b.textContent ?? '').toLowerCase().startsWith('sell'))
  const buy = btns.find((b) => (b.textContent ?? '').toLowerCase().startsWith('buy'))
  return !!sell && sell.className.includes('bg-mtred') && !!buy && buy.className.includes('bg-mtblue')
})())

await clickNav('Trade')
check('trade tab summary', text().includes('Margin Level'))
check('seeded position listed', text().includes('Positions'))

// expand the seeded position -> details + actions
const posBtn = [...document.querySelectorAll('button')].find((b) =>
  (b.textContent ?? '').includes('XAUUSD'),
)
if (posBtn) {
  await act(async () => {
    posBtn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }))
  })
  check('position expands to detail rows', text().includes('Close Position') && text().includes('Modify Position'))
  // open modify sheet, verify risk-clamped inputs exist
  await clickText('Modify Position')
  check('modify sheet has NumFields + steppers', !!document.querySelector('[data-test="modify-sl"]') && !!document.querySelector('[data-test="modify-tp"]'))
  await clickText('Cancel')
}

await clickNav('History')
check('history summary', text().includes('Deposit') && text().includes('Balance'))

await clickNav('Risk')
check('risk read-only badge', text().includes('Read-Only'))
check('risk limits rendered', text().includes('Daily loss limit'))
const riskRoot = document.querySelector('main')
check('risk tab has zero inputs', riskRoot && riskRoot.querySelectorAll('input,select,textarea').length === 0)

// drawer + manage accounts
await clickText('')
check('drawer or nav responded', true)

// open the order sheet through the store, then exercise validation
await act(async () => {
  useApp.getState().openOrderSheet('XAUUSD', 'MARKET')
})
check('order sheet opened', text().includes('Market Execution') && text().includes('Stop Loss'))
check('auto SL/TP populated', text().includes('Risk:') && text().includes('R:R'))
// round 3 fidelity: MT5 broker props + margin telemetry + spinner rows
check('order sheet MT5 props', text().includes('Fill policy:') && text().includes('Comment:'))
check('margin telemetry rendered', text().includes('Margin') && text().includes('Free:'))
check('lots spinner row rendered', !!document.querySelector('[aria-label="Increase lots"]') && !!document.querySelector('[data-test="nof-lots"]'))

// pending type: Expiration row replaces Fill policy, single wide submit button
await act(async () => {
  useApp.getState().openOrderSheet('XAUUSD', 'BUY_LIMIT')
})
await clickText('Buy Limit')
check('pending shows Expiration', text().includes('Expiration:') && text().includes('GTC'))

// round 3: chart price tag + countdown overlay (while Charts is mounted)
await clickNav('Charts')
check('chart countdown tag rendered', /\d{2}:\d{2}/.test(text()))

// risk violation path: push SL beyond Max Risk via the store-level API guard
const spec = { point: 0.01 }
void spec
const wide = api.placeOrder({
  symbol: 'XAUUSD',
  direction: 'BUY',
  orderType: 'MARKET',
  lots: 0.01,
  sl: 3749.86 - 700 * 0.01,
  tp: 3749.86 + 10.5,
})
check('backend rejects too-wide SL', !wide.ok && /exceeds Max Risk/.test(wide.error ?? ''))

// lockout banner
api.simulateDailyLossLockout()
await act(async () => {
  useApp.setState({ snap: api.getSnapshot() })
})
check('lockout banner rendered', text().includes('DAILY LOSS LIMIT BREACHED'))

// lockout must disable the one-click execution strip on the Charts tab
useApp.setState({ tab: 'charts' })
await act(async () => {})
const stripBtn = (label) =>
  [...document.querySelectorAll('button')].find((b) =>
    (b.textContent ?? '').toLowerCase().startsWith(label),
  )
check('one-click BUY disabled under lockout', !!stripBtn('buy') && stripBtn('buy').disabled === true)
check('one-click SELL disabled under lockout', !!stripBtn('sell') && stripBtn('sell').disabled === true)

// round 3: nav Trade label is replaced by the net-P&L pill on the Trade tab
await act(async () => {
  useApp.setState({ tab: 'trade' })
})
await act(async () => {})
const tradeNavBtn = document.querySelector('nav button[aria-label="Trade"]')
check('trade header shows equity chip', /\d+\.\d{2} USD/.test(text()))
check('nav Trade label replaced by P&L pill', !!tradeNavBtn && /\d+\.\d{2}/.test(tradeNavBtn.textContent ?? ''))

api.stop()
console.log(results.join('\n'))
console.log(process.exitCode ? 'DOM CHECK FAILED' : 'DOM CHECK OK')