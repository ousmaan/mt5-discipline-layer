import { useApp } from './store/appStore'
import BottomNav from './components/layout/BottomNav'
import AppDrawer from './components/layout/AppDrawer'
import ManageAccountsModal from './components/layout/ManageAccountsModal'
import LockBanner from './components/layout/LockBanner'
import Toast from './components/layout/Toast'
import QuotesTab from './components/quotes/QuotesTab'
import ChartsTab from './components/charts/ChartsTab'
import TradeTab from './components/trade/TradeTab'
import HistoryTab from './components/history/HistoryTab'
import RiskTab from './components/risk/RiskTab'
import NewOrderSheet from './components/orders/NewOrderSheet'

export default function App() {
  const tab = useApp((s) => s.tab)

  return (
    // Desktop: center the phone frame on a near-black page. Mobile: fill 100dvh.
    <div className="min-h-screen bg-pagebg">
      <div
        className="relative mx-auto flex w-full max-w-[430px] flex-col overflow-hidden border-x border-hair bg-black text-white"
        style={{ height: '100dvh' }}
      >
        <LockBanner />

        <main className="flex min-h-0 flex-1 flex-col">
          {tab === 'quotes' && <QuotesTab />}
          {tab === 'charts' && <ChartsTab />}
          {tab === 'trade' && <TradeTab />}
          {tab === 'history' && <HistoryTab />}
          {tab === 'risk' && <RiskTab />}
        </main>

        <BottomNav />

        {/* overlays (rendered inside the phone frame) */}
        <AppDrawer />
        <ManageAccountsModal />
        <NewOrderSheet />
        <Toast />
      </div>
    </div>
  )
}