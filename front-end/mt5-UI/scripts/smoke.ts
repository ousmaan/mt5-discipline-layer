/* Headless smoke test for the simulated backend (run via esbuild + node). */
import { SimulatedTradingApi } from '../src/services/tradingApi'

const api = new SimulatedTradingApi()
api.start()

const snap0 = api.getSnapshot()
console.log('quotes:')
for (const q of snap0.quotes) {
  console.log(
    `  ${q.symbol} bid=${q.bid} ask=${q.ask} spread=${q.spreadPoints}pts chg=${q.changePoints.toFixed(0)} (${q.changePct.toFixed(2)}%)`,
  )
}
console.log(
  `account: balance=${snap0.account.balance.toFixed(2)} equity=${snap0.account.equity.toFixed(2)} margin=${snap0.account.margin.toFixed(2)}`,
)
console.log(
  `positions=${snap0.positions.length} orders=${snap0.orders.length} deals=${snap0.deals.length} closed=${snap0.closedPositions.length}`,
)
console.log('risk:', JSON.stringify(snap0.risk))

// 1) compliant market order
const r1 = api.placeOrder({ symbol: 'EURUSD', direction: 'BUY', orderType: 'MARKET', lots: 0.01 })
console.log('market BUY 0.01 EURUSD ->', JSON.stringify(r1))

// 2) lots over max -> rejected
const r2 = api.placeOrder({ symbol: 'EURUSD', direction: 'BUY', orderType: 'MARKET', lots: 0.6 })
console.log('over-lots order ->', JSON.stringify(r2))

// 3) pending order then cancel (XAUUSD: 70 pts = $0.70 distance → $7.00 risk; 105 pts → $10.50)
const r3 = api.placeOrder({
  symbol: 'XAUUSD',
  direction: 'BUY',
  orderType: 'BUY_LIMIT',
  lots: 0.01,
  price: 3700,
  sl: 3699.3,
  tp: 3701.05,
})
console.log('buy limit ->', JSON.stringify(r3))
if (r3.ok) console.log('cancel ->', JSON.stringify(api.cancelOrder(r3.id!)))

// 4) modify position with too-wide SL -> rejected
const posId = snap0.positions[0].id
const m1 = api.modifyPosition(posId, { sl: 3740, tp: 3760 })
console.log('modify SL too wide ->', JSON.stringify(m1))
const m2 = api.modifyPosition(posId, { sl: 3748.5, tp: 3750.4 })
console.log('modify SL tightened ->', JSON.stringify(m2))

// 5) daily loss lockout
api.simulateDailyLossLockout()
const snapL = api.getSnapshot()
console.log(
  `lockout=${snapL.risk.lockout} realized=${snapL.risk.dailyRealizedUsd.toFixed(2)} cooldown=${snapL.risk.cooldownUntil != null}`,
)
const r4 = api.placeOrder({ symbol: 'XAUUSD', direction: 'SELL', orderType: 'MARKET', lots: 0.01 })
console.log('order during lockout ->', JSON.stringify(r4))

// 6) let ticks run, then verify live updates + series
setTimeout(() => {
  const s2 = api.getSnapshot()
  const g = s2.quotes.find((q) => q.symbol === 'XAUUSD')!
  console.log(`after ticks: XAUUSD bid=${g.bid} dir=${g.dir} time=${g.time}`)
  console.log(
    `positions now=${s2.positions.length} (expect 2: seeded + EURUSD buy) floating equity=${s2.account.equity.toFixed(2)}`,
  )
  console.log(`series lens: M1=${api.getSeries('XAUUSD', 'M1').length} M5=${api.getSeries('XAUUSD', 'M5').length} H4=${api.getSeries('XAUUSD', 'H4').length}`)
  // 7) close position
  const closed = api.closePosition(s2.positions[1].id)
  console.log('close EURUSD ->', JSON.stringify(closed))
  api.stop()
  console.log('SMOKE OK')
}, 2300)