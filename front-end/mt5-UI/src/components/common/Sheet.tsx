import { useRef, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'

/**
 * MT5-style bottom action sheet. Renders inside the phone frame (absolute),
 * with a dimmed backdrop and slide-up animation.
 *
 * The top notch is a grab handle: tap to close, or touch-hold-drag down to
 * dismiss (flick-aware). A drag that doesn't pass the threshold springs back.
 */
export default function Sheet({
  open,
  onClose,
  children,
  maxHeight = '86%',
}: {
  open: boolean
  onClose: () => void
  children: ReactNode
  maxHeight?: string
}) {
  const cardRef = useRef<HTMLDivElement>(null)
  const drag = useRef<{ startY: number; lastY: number; lastT: number; moved: boolean } | null>(null)
  /** A real drag happened — swallow the trailing synthetic click. */
  const suppressClick = useRef(false)

  if (!open) return null

  const onGrabDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const card = cardRef.current
    if (!card) return
    drag.current = { startY: e.clientY, lastY: e.clientY, lastT: performance.now(), moved: false }
    card.style.transition = 'none'
    e.currentTarget.setPointerCapture(e.pointerId)
    e.preventDefault()
  }

  const onGrabMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current
    const card = cardRef.current
    if (!d || !card) return
    const raw = e.clientY - d.startY
    if (Math.abs(raw) > 6) d.moved = true
    // Full tracking downward; slight rubber-band when dragged upward.
    const clamped = raw < 0 ? raw * 0.15 : raw
    card.style.transform = `translateY(${clamped}px)`
    d.lastY = e.clientY
    d.lastT = performance.now()
  }

  const onGrabUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current
    const card = cardRef.current
    drag.current = null
    if (!d || !card) return
    if (!d.moved) {
      // Plain tap on the handle strip — same behaviour as before.
      card.style.transform = ''
      onClose()
      return
    }
    suppressClick.current = true
    const dy = e.clientY - d.startY
    const dt = performance.now() - d.lastT
    const velocity = (e.clientY - d.lastY) / Math.max(dt, 1) // px/ms
    if (dy > 80 || velocity > 0.45) {
      card.style.transform = ''
      onClose()
    } else {
      // Spring back.
      card.style.transition = 'transform 180ms ease-out'
      card.style.transform = 'translateY(0px)'
      window.setTimeout(() => {
        if (cardRef.current) cardRef.current.style.transition = ''
      }, 220)
    }
  }

  const onGrabCancel = () => {
    const card = cardRef.current
    drag.current = null
    if (card) {
      card.style.transition = 'transform 180ms ease-out'
      card.style.transform = 'translateY(0px)'
      window.setTimeout(() => {
        if (cardRef.current) cardRef.current.style.transition = ''
      }, 220)
    }
  }

  const onGrabClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (suppressClick.current) {
      // Trailing click after a drag — swallow it.
      suppressClick.current = false
      e.preventDefault()
      e.stopPropagation()
      return
    }
    onClose()
  }

  return (
    <div className="absolute inset-0 z-50">
      <div className="absolute inset-0 bg-black/65 animate-fade-in" onClick={onClose} />
      <div
        ref={cardRef}
        className="absolute bottom-0 left-0 right-0 rounded-t-2xl bg-panel border-t border-sheetline animate-sheet-up flex flex-col"
        style={{ maxHeight }}
      >
        <div
          role="button"
          aria-label="Drag down or tap to close"
          onPointerDown={onGrabDown}
          onPointerMove={onGrabMove}
          onPointerUp={onGrabUp}
          onPointerCancel={onGrabCancel}
          onClick={onGrabClick}
          style={{ touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none' }}
          className="flex cursor-grab justify-center pt-2.5 pb-2.5 shrink-0 active:cursor-grabbing"
        >
          <div className="h-1 w-9 rounded-full bg-leader" />
        </div>
        <div className="overflow-y-auto pb-[env(safe-area-inset-bottom)]">{children}</div>
      </div>
    </div>
  )
}

/** Full-width action row inside a sheet (MT5 context menu style). */
export function SheetAction({
  label,
  onClick,
  danger = false,
  icon,
}: {
  label: string
  onClick: () => void
  danger?: boolean
  icon?: ReactNode
}) {
  return (
    <button
      onClick={onClick}
      className={`flex w-full items-center gap-3 px-5 py-3.5 text-[15px] canhover:bg-pill active:bg-pill border-b border-pill last:border-b-0 ${
        danger ? 'text-mtred' : 'text-white'
      }`}
    >
      {icon}
      {label}
    </button>
  )
}
