import { useApp } from '../../store/appStore'

/** Transient execution feedback (order filled / rejected / risk warning). */
export default function Toast() {
  const toast = useApp((s) => s.toast)
  if (!toast) return null
  const color =
    toast.kind === 'ok' ? 'text-tpc' : toast.kind === 'err' ? 'text-mtred' : 'text-mtblue'
  const dot = toast.kind === 'ok' ? 'bg-tpc' : toast.kind === 'err' ? 'bg-mtred' : 'bg-mtblue'
  return (
    <div className="pointer-events-none absolute bottom-[calc(70px+env(safe-area-inset-bottom))] left-0 right-0 z-[60] flex justify-center px-4">
      <div className="animate-toast-in flex max-w-full items-center gap-2 rounded-lg border border-sheetline bg-panel/95 px-3 py-2 shadow-xl shadow-black/50">
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dot}`} />
        <span className={`truncate text-[12px] font-medium tabular-nums ${color}`}>
          {toast.msg}
        </span>
      </div>
    </div>
  )
}