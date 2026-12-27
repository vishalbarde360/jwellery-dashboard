import { useRef, useState } from 'react';
import api, { errMsg } from '../api';

// Browsers cannot report whether the printer actually produced a usable label.
export default function useLabelPrint(onSaved) {
  const [pending, setPending] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const token = useRef('');

  const startPrint = (items) => {
    if (!items.length || pending) return;
    if (items.some((item) => item.labelPrintCount > 0) && !window.confirm('Some selected labels are already marked printed. Print them again?')) return;
    setError('');
    token.current = globalThis.crypto?.randomUUID?.() || `label-${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
    setPending(items.map((item) => item._id));
    window.print();
  };

  const confirmPrinted = async () => {
    if (!pending || saving) return;
    setSaving(true);
    setError('');
    try {
      let printedAt;
      for (let offset = 0; offset < pending.length; offset += 1000) {
        const { data } = await api.post('/barcodes/printed', { itemIds: pending.slice(offset, offset + 1000), token: token.current });
        printedAt = data.printedAt;
      }
      onSaved?.(pending, printedAt);
      setPending(null);
    } catch (e) { setError(`Could not save all print statuses: ${errMsg(e)}. Some may already be saved; retry confirmation to finish.`); }
    finally { setSaving(false); }
  };

  const dismiss = () => { if (!saving) { setPending(null); setError(''); } };
  return { pending, saving, error, startPrint, confirmPrinted, dismiss };
}
