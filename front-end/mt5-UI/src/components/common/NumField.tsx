import { useState } from 'react'

interface NumFieldProps {
  value: number | null
  /** Commit parsed value (null when cleared and `allowEmpty`). */
  onCommit: (v: number | null) => void
  /** Decimal places used for display formatting. */
  digits?: number
  /** Placeholder when empty. */
  placeholder?: string
  /** Extra layout classes (width etc.). */
  className?: string
  /** When false, clearing the field restores the previous value on blur. */
  allowEmpty?: boolean
  /** Render without box chrome (for MT5-style bordered rows). */
  bare?: boolean
  'data-test'?: string
}

/**
 * MT5-style numeric pill input.
 *
 * Unlike a controlled `type="number"` (which re-formats on every keystroke and
 * eats decimal points mid-typing), this keeps a local text buffer and commits
 * on blur / Enter — so users can type "3749." or "0.0" naturally.
 */
export default function NumField({
  value,
  onCommit,
  digits = 2,
  placeholder,
  className = '',
  allowEmpty = true,
  bare = false,
  ...rest
}: NumFieldProps) {
  const [buf, setBuf] = useState<string | null>(null)
  const display = buf ?? (value == null ? '' : value.toFixed(digits))

  const commit = () => {
    if (buf == null) return
    setBuf(null)
    const v = parseFloat(buf.replace(',', '.'))
    if (Number.isNaN(v)) {
      if (!allowEmpty && value != null) onCommit(value)
      else onCommit(null)
      return
    }
    onCommit(v)
  }

  return (
    <input
      {...rest}
      inputMode="decimal"
      autoComplete="off"
      autoCorrect="off"
      spellCheck={false}
      value={display}
      placeholder={placeholder}
      onChange={(e) => setBuf(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
      }}
      className={
        bare
          ? `bg-transparent px-0 py-0 text-right text-[15px] font-bold tabular-nums text-white outline-none placeholder:font-normal placeholder:text-txt2 ${className}`
          : `w-full rounded-lg bg-pill border border-inputline px-2 py-2 text-center text-[13px] font-semibold tabular-nums text-white outline-none placeholder:font-normal placeholder:text-txt2 focus:border-mtblue ${className}`
      }
    />
  )
}