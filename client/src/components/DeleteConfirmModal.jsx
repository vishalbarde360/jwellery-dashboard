import { useEffect, useRef } from 'react';

export default function DeleteConfirmModal({
  open,
  title,
  description,
  details,
  reasonLabel,
  reason,
  onReasonChange,
  reasonPlaceholder,
  confirmValueLabel,
  expectedValue,
  confirmValue,
  onConfirmValueChange,
  error,
  busy = false,
  onCancel,
  onConfirm,
}) {
  const dialogRef = useRef(null);
  const cancelRef = useRef(onCancel);
  const busyRef = useRef(busy);

  useEffect(() => { cancelRef.current = onCancel; }, [onCancel]);
  useEffect(() => { busyRef.current = busy; }, [busy]);

  useEffect(() => {
    if (!open) return undefined;
    const previouslyFocused = document.activeElement;
    dialogRef.current?.querySelector('[data-modal-autofocus]')?.focus();
    const handleKeyDown = (event) => {
      if (event.key === 'Escape' && !busyRef.current) {
        event.preventDefault();
        cancelRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = dialogRef.current?.querySelectorAll('button:not(:disabled), input:not(:disabled), textarea:not(:disabled)');
      if (!focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      previouslyFocused?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-slate-950/55 p-4 backdrop-blur-sm sm:p-6"
      onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onCancel(); }}
    >
      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-confirm-title"
        aria-describedby="delete-confirm-description"
        className="my-auto w-full max-w-xl overflow-hidden rounded-2xl border border-white/80 bg-white shadow-2xl shadow-slate-950/30"
      >
        <header className="flex items-start gap-4 border-b border-paper-line bg-gradient-to-br from-ruby-soft/70 via-white to-paper/80 p-5 sm:p-6">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-ruby text-white shadow-lg shadow-ruby/20" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" className="h-6 w-6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 7h16M10 11v6m4-6v6M5 7l1 13h12l1-13M9 7V4h6v3" />
            </svg>
          </div>
          <div className="min-w-0 flex-1">
            <span className="inline-flex rounded-full border border-ruby/15 bg-white/80 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.16em] text-ruby">Delete confirmation</span>
            <h2 id="delete-confirm-title" className="mt-2 text-xl font-extrabold leading-tight text-ink sm:text-2xl">{title}</h2>
            <p id="delete-confirm-description" className="mt-2 text-sm leading-6 text-slate-600">{description}</p>
          </div>
          <button type="button" aria-label="Close dialog" className="rounded-lg p-2 text-slate-500 transition hover:bg-white hover:text-ink disabled:opacity-50" onClick={onCancel} disabled={busy}>
            <svg viewBox="0 0 20 20" fill="none" className="h-5 w-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="m5 5 10 10M15 5 5 15" /></svg>
          </button>
        </header>

        <div className="space-y-4 p-5 sm:p-6">
          {details && <div className="flex items-start gap-3 rounded-xl border border-paper-line bg-paper/70 p-3.5 text-sm text-slate-700">
            <span className="mt-0.5 text-gold-deep" aria-hidden="true">
              <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><circle cx="10" cy="10" r="7.5" /><path d="M10 9v4m0-7h.01" /></svg>
            </span>
            <span className="min-w-0 break-words">{details}</span>
          </div>}

          {reasonLabel && <div>
            <label className="label" htmlFor="delete-confirm-reason">{reasonLabel}</label>
            <textarea
              id="delete-confirm-reason"
              className="input min-h-24 resize-y !rounded-xl focus:!border-ruby"
              value={reason}
              onChange={(event) => onReasonChange(event.target.value)}
              placeholder={reasonPlaceholder || 'Enter a reason'}
              data-modal-autofocus
              disabled={busy}
            />
          </div>}

          {confirmValueLabel && <div>
            <label className="label" htmlFor="delete-confirm-value">{confirmValueLabel} <span className="font-mono font-extrabold text-ruby">{expectedValue}</span></label>
            <input
              id="delete-confirm-value"
              className="input !rounded-xl font-mono uppercase tracking-wide focus:!border-ruby"
              value={confirmValue}
              onChange={(event) => onConfirmValueChange(event.target.value)}
              autoComplete="off"
              data-modal-autofocus={!reasonLabel ? '' : undefined}
              disabled={busy}
            />
          </div>}

          {error && <p role="alert" className="flex items-start gap-2 rounded-xl border border-ruby/20 bg-ruby-soft px-3.5 py-3 text-sm font-semibold text-ruby">
            <svg viewBox="0 0 20 20" fill="none" className="mt-0.5 h-4 w-4 shrink-0" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="10" cy="10" r="7.5" /><path d="M10 6v5m0 2.5h.01" /></svg>
            <span>{error}</span>
          </p>}
        </div>

        <footer className="flex flex-col-reverse gap-3 border-t border-paper-line bg-paper/50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p className="text-xs leading-5 text-slate-500">This action cannot be undone.</p>
          <div className="flex justify-end gap-2.5">
            <button type="button" className="btn-ghost !rounded-lg" onClick={onCancel} disabled={busy} data-modal-autofocus={!reasonLabel && !confirmValueLabel ? '' : undefined}>Keep it</button>
            <button type="button" className="btn !rounded-lg bg-ruby text-white shadow-sm shadow-ruby/20 hover:bg-ruby/90 disabled:cursor-wait" onClick={onConfirm} disabled={busy}>
              {busy ? 'Deleting…' : 'Delete permanently'}
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}
