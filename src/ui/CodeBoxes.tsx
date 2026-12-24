import { useId, useState, type RefObject } from 'react'

const LENGTH = 6
const digits = (s: string) => s.replace(/\D/g, '').slice(0, LENGTH)

/**
 * The sign-in code as six boxes. One real input lies over them, so iPhone's keyboard can offer the code from Mail or
 * Messages (one-time-code), paste works, and a screen reader hears one field with one label. The boxes are drawn
 * from its value and hidden from assistive tech. The caret always sits at the end: typing fills the next box and
 * Backspace steps back. A full code (typed, pasted or filled in) calls `onComplete`.
 */
export function CodeBoxes({
  value,
  onChange,
  onComplete,
  inputRef,
  invalid,
  disabled,
  describedBy,
}: {
  value: string
  onChange: (code: string) => void
  onComplete: (code: string) => void
  inputRef: RefObject<HTMLInputElement | null>
  invalid?: boolean
  disabled?: boolean
  describedBy?: string
}) {
  const [focused, setFocused] = useState(false)
  const labelId = useId()
  const set = (raw: string, retry = false) => {
    const code = digits(raw)
    // The same full code pasted again (after an error, say) tries it again.
    if (code === value) return void (retry && code.length === LENGTH && onComplete(code))
    onChange(code)
    if (code.length === LENGTH) onComplete(code)
  }
  const toEnd = (el: HTMLInputElement) => {
    const end = el.value.length
    if (el.selectionStart !== end || el.selectionEnd !== end) el.setSelectionRange(end, end)
  }
  const active = Math.min(value.length, LENGTH - 1)

  return (
    <label className={`code-field${invalid ? ' invalid' : ''}`}>
      <span className="code-label" id={labelId}>
        6-digit code
      </span>
      <span className="code-boxes">
        <input
          ref={inputRef}
          className="code-input"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="\d*"
          maxLength={LENGTH}
          autoCorrect="off"
          spellCheck={false}
          // Password managers: there's nothing saved to fill here, so keep their icons off the boxes.
          data-1p-ignore=""
          data-lpignore="true"
          data-bwignore=""
          data-form-type="other"
          aria-labelledby={labelId}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          disabled={disabled}
          value={value}
          onChange={(e) => set(e.target.value)}
          // maxLength would cut a pasted "424 242" short, so take the digits from the clipboard instead.
          onPaste={(e) => {
            e.preventDefault()
            set(e.clipboardData.getData('text'), true)
          }}
          onFocus={(e) => {
            setFocused(true)
            toEnd(e.currentTarget)
          }}
          onBlur={() => setFocused(false)}
          onSelect={(e) => toEnd(e.currentTarget)}
        />
        <span className="code-row" aria-hidden>
          {Array.from({ length: LENGTH }, (_, i) => (
            <span key={i} className={`code-box${focused && i === active ? ' active' : ''}${value[i] ? ' filled' : ''}`}>
              {value[i] ?? ''}
            </span>
          ))}
        </span>
      </span>
    </label>
  )
}
