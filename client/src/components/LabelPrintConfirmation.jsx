export default function LabelPrintConfirmation({ pending, saving, error, confirmPrinted, dismiss }) {
  return (
    <div className="print:hidden space-y-2" role="status">
      {error && <p className="text-sm text-red-700">{error}</p>}
      {pending && <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm">
        <p>Did all {pending.length} selected label{pending.length === 1 ? '' : 's'} print correctly? Confirm only after checking the printed labels.</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" className="btn-primary" disabled={saving} onClick={confirmPrinted}>{saving ? 'Saving…' : 'Yes, mark printed'}</button>
          <button type="button" className="btn-ghost" disabled={saving} onClick={dismiss}>No / cancelled</button>
        </div>
      </div>}
    </div>
  );
}
