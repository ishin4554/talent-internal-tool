import { type KeyboardEvent, type ReactNode, useCallback, useEffect, useRef, useState } from 'react'

export interface ConfirmOptions {
  message: string
  confirmLabel: string
  cancelLabel?: string
  danger?: boolean
}

interface Props extends ConfirmOptions {
  /** Extra content under the message (details, options). */
  children?: ReactNode
  confirmDisabled?: boolean
  onConfirm: () => void
  onCancel: () => void
}

/** In-page confirmation for hard-to-undo actions. Focus starts on cancel so Enter never confirms by accident. */
export function ConfirmDialog({ message, confirmLabel, cancelLabel = '取消', danger = false, children, confirmDisabled = false, onConfirm, onCancel }: Props) {
  const cancelRef = useRef<HTMLButtonElement>(null)
  useEffect(() => cancelRef.current?.focus(), [])

  const boxRef = useRef<HTMLDivElement>(null)
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      // Keep Esc from also closing the candidate panel underneath.
      e.stopPropagation()
      onCancel()
      return
    }
    if (e.key !== 'Tab') return
    // Keep focus inside the box while it is open.
    const buttons = [...(boxRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)') ?? [])]
    const first = buttons[0]
    const last = buttons.at(-1)
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus() }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus() }
  }

  return (
    <div className="confirm-backdrop" onKeyDown={onKeyDown} onMouseDown={(e) => e.preventDefault()} onClick={(e) => e.stopPropagation()}>
      <div ref={boxRef} className="confirm-box" role="alertdialog" aria-modal="true" aria-labelledby="confirm-message">
        <p id="confirm-message">{message}</p>
        {children}
        <div className="confirm-actions">
          <button ref={cancelRef} type="button" className="btn" onClick={onCancel}>{cancelLabel}</button>
          <button type="button" className={`btn ${danger ? 'danger-solid' : 'primary'}`} onClick={onConfirm} disabled={confirmDisabled}>{confirmLabel}</button>
        </div>
      </div>
    </div>
  )
}

/** `await confirm({...})` resolves true/false; render `dialog` somewhere in the component. */
export function useConfirm(): { confirm: (o: ConfirmOptions) => Promise<boolean>; dialog: ReactNode } {
  const [pending, setPending] = useState<{ options: ConfirmOptions; resolve: (ok: boolean) => void } | null>(null)
  const confirm = useCallback((options: ConfirmOptions) => new Promise<boolean>((resolve) => setPending({ options, resolve })), [])
  // Unmounting with a question open (e.g. the panel closed) counts as cancel, so callers never hang.
  const pendingRef = useRef(pending)
  pendingRef.current = pending
  useEffect(() => () => pendingRef.current?.resolve(false), [])
  const settle = (ok: boolean) => {
    pending?.resolve(ok)
    setPending(null)
  }
  const dialog = pending ? <ConfirmDialog {...pending.options} onConfirm={() => settle(true)} onCancel={() => settle(false)} /> : null
  return { confirm, dialog }
}
