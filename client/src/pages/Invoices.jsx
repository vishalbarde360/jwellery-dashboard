import { useEffect, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import api, { errMsg } from '../api';
import { useAuth } from '../context/AuthContext';
import { money } from '../status';
import { fmtDateTime } from '../format';
import { Notice, Table } from '../components/Bits';
import DeleteConfirmModal from '../components/DeleteConfirmModal';

export default function Invoices() {
  const { settings, can } = useAuth();
  const [tick, setTick] = useState(0); // bump to reload the list
  const [sp, setSp] = useSearchParams();
  const q = sp.get('q') || '', from = sp.get('from') || '', to = sp.get('to') || '', mode = sp.get('mode') || '';
  const [list, setList] = useState([]);
  const [msg, setMsg] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [deleteNumber, setDeleteNumber] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const deleted = useLocation().state?.deleted; // set after a bill is deleted
  const set = (k) => (e) => { const n = new URLSearchParams(sp); e.target.value ? n.set(k, e.target.value) : n.delete(k); setSp(n, { replace: true }); };

  useEffect(() => {
    const t = setTimeout(() => api.get('/invoices', { params: { q, from, to, mode } }).then((r) => { setList(r.data); setMsg(null); }).catch((e) => setMsg({ type: 'err', text: errMsg(e) })), 200);
    return () => clearTimeout(t);
  }, [q, from, to, mode, tick]);

  const openDelete = (invoice) => {
    setDeleteTarget(invoice);
    setDeleteReason('');
    setDeleteNumber('');
    setDeleteError('');
  };

  const closeDelete = () => {
    if (deleting) return;
    setDeleteTarget(null);
    setDeleteError('');
  };

  // Delete a bill for good (owner only), after confirming the reason and bill number in the app modal.
  const del = async () => {
    if (!deleteTarget || deleting) return;
    if (deleteReason.trim().length < 3) return setDeleteError('Write the reason for deleting the bill.');
    if (deleteNumber.trim().toUpperCase() !== deleteTarget.invoiceNo.toUpperCase()) return setDeleteError('Bill number did not match. Nothing was deleted.');
    setDeleteError('');
    setDeleting(true);
    try {
      await api.delete(`/invoices/${deleteTarget._id}`, { data: { reason: deleteReason.trim() } });
      const invoiceNo = deleteTarget.invoiceNo;
      setDeleteTarget(null);
      setTick((t) => t + 1);
      setTimeout(() => setMsg({ type: 'ok', text: `Bill ${invoiceNo} deleted. Its pieces are back in stock.` }), 300);
    } catch (x) { setDeleteError(errMsg(x)); }
    finally { setDeleting(false); }
  };


  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-extrabold text-ink">Invoices</h1>
      <Notice msg={msg || (deleted ? { type: 'ok', text: `Bill ${deleted} deleted. Its pieces are back in stock.` } : null)} />
      <div className="flex flex-wrap items-end gap-3">
        <div><label className="label" htmlFor="iq">Bill number, customer or phone</label><input id="iq" className="input !w-72" value={q} onChange={set('q')} /></div>
        <div><label className="label" htmlFor="if">From</label><input id="if" type="date" className="input" value={from} onChange={set('from')} /></div>
        <div><label className="label" htmlFor="it">To</label><input id="it" type="date" className="input" value={to} onChange={set('to')} /></div>
        <div><label className="label" htmlFor="im">Paid by</label><select id="im" className="input" value={mode} onChange={set('mode')}><option value="">Any</option><option value="cash">Cash</option><option value="upi">UPI</option><option value="card">Card</option><option value="bank">Bank transfer</option></select></div>
      </div>
      <Table head={['Bill', 'Date', 'Customer', 'Pieces', 'Total', 'Status', ...(can('invoices.delete') ? [''] : [])]} min={720}>
        {list.map((i) => <tr key={i._id} className="border-b border-paper-line"><td className="p-3 font-semibold"><Link className="text-ink-500 underline" to={`/invoices/${i._id}`}>{i.invoiceNo}</Link></td><td className="p-3">{fmtDateTime(i.createdAt, settings.timezone)}</td><td className="p-3">{i.customer?.name || 'Walk-in'}</td><td className="p-3">{i.lines.length}</td><td className="p-3">{money(i.grandTotal)}</td><td className={`p-3 font-semibold ${i.status === 'void' ? 'text-ruby' : ''}`}>{i.status === 'void' ? 'Cancelled' : 'Paid'}</td>{can('invoices.delete') && <td className="p-3 text-right"><button className="rounded-md border border-ruby px-3 py-1 text-xs font-semibold text-ruby hover:bg-ruby-soft" onClick={() => openDelete(i)}>Delete</button></td>}</tr>)}
        {!list.length && <tr><td className="p-4 text-slate-500" colSpan={7}>No bills found.</td></tr>}
      </Table>
      <DeleteConfirmModal
        open={!!deleteTarget}
        title={deleteTarget ? `Delete bill ${deleteTarget.invoiceNo} for good?` : ''}
        description="It disappears from invoices, sales and reports, and its pieces go back into stock."
        details={deleteTarget && `${deleteTarget.customer?.name || 'Walk-in'} · ${money(deleteTarget.grandTotal)}`}
        reasonLabel="Why is it being deleted?"
        reason={deleteReason}
        onReasonChange={(value) => { setDeleteReason(value); setDeleteError(''); }}
        reasonPlaceholder="Enter the reason for deleting this bill"
        confirmValueLabel="Type the bill number"
        expectedValue={deleteTarget?.invoiceNo}
        confirmValue={deleteNumber}
        onConfirmValueChange={(value) => { setDeleteNumber(value); setDeleteError(''); }}
        error={deleteError}
        busy={deleting}
        onCancel={closeDelete}
        onConfirm={del}
      />
    </div>
  );
}
