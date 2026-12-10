import { useEffect, useRef } from 'react';

export default function CancelBillModal({ open, invoiceNo, details, reason, onReasonChange, error, busy = false, onCancel, onConfirm }) {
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
      const focusable = dialogRef.current?.querySelectorAll('button:not(:disabled), textarea:not(:disabled)');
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
        aria-labelledby="cancel-bill-title"
        aria-describedby="cancel-bill-description"
        className="my-auto w-full max-w-xl overflow-hidden rounded-2xl border border-white/80 bg-white shadow-2xl shadow-slate-950/30"
      >
        <header className="flex items-start gap-4 border-b border-paper-line bg-gradient-to-br from-gold-soft/70 via-white to-paper/80 p-5 sm:p-6">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-ink text-gold-soft shadow-lg shadow-ink/20" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" className="h-6 w-6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M6 3.75h12v16.5l-3-1.75-3 1.75-3-1.75-3 1.75z" />
              <path d="M9 9h6m-6 3.5h3m2.5 2.5 3 3m0-3-3 3" />
            </svg>
          </div>
          <div className="min-w-0 flex-1">
            <span className="inline-flex rounded-full border border-gold-deep/15 bg-white/80 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.16em] text-gold-deep">Cancellation review</span>
            <h2 id="cancel-bill-title" className="mt-2 text-xl font-extrabold leading-tight text-ink sm:text-2xl">Cancel bill {invoiceNo}?</h2>
            <p id="cancel-bill-description" className="mt-2 text-sm leading-6 text-slate-600">The bill will be marked cancelled, its pieces will return to stock, and it will stop counting as a sale. The invoice record and number stay in the records.</p>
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

          <div>
            <label className="label" htmlFor="cancel-bill-reason">Reason for cancellation <span className="text-ruby">(required)</span></label>
            <textarea
              id="cancel-bill-reason"
              className="input min-h-28 resize-y !rounded-xl focus:!border-gold-deep"
              value={reason}
              onChange={(event) => onReasonChange(event.target.value)}
              placeholder="Add a short reason for the audit record"
              data-modal-autofocus
              disabled={busy}
              aria-invalid={!!error}
              aria-describedby={error ? 'cancel-bill-error' : undefined}
            />
          </div>

          {error && <p id="cancel-bill-error" role="alert" className="flex items-start gap-2 rounded-xl border border-ruby/20 bg-ruby-soft px-3.5 py-3 text-sm font-semibold text-ruby">
            <svg viewBox="0 0 20 20" fill="none" className="mt-0.5 h-4 w-4 shrink-0" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="10" cy="10" r="7.5" /><path d="M10 6v5m0 2.5h.01" /></svg>
            <span>{error}</span>
          </p>}
        </div>

        <footer className="flex flex-col-reverse gap-3 border-t border-paper-line bg-paper/50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p className="text-xs leading-5 text-slate-500">This action returns all billed pieces to available stock.</p>
          <div className="flex justify-end gap-2.5">
            <button type="button" className="btn-ghost !rounded-lg" onClick={onCancel} disabled={busy}>Keep bill</button>
            <button type="button" className="btn !rounded-lg bg-ruby text-white shadow-sm shadow-ruby/20 hover:bg-ruby/90 disabled:cursor-wait" onClick={onConfirm} disabled={busy}>
              {busy ? 'Cancelling…' : 'Confirm cancellation'}
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}
