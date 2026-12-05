import { useEffect, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import api, { errMsg } from '../api';
import { useAuth } from '../context/AuthContext';
import { money } from '../status';
import { fmtDateTime } from '../format';
import { Notice, Table } from '../components/Bits';

export default function Invoices() {
  const { settings, can } = useAuth();
  const [tick, setTick] = useState(0); // bump to reload the list
  const [sp, setSp] = useSearchParams();
  const q = sp.get('q') || '', from = sp.get('from') || '', to = sp.get('to') || '', mode = sp.get('mode') || '';
  const [list, setList] = useState([]);
  const [msg, setMsg] = useState(null);
  const deleted = useLocation().state?.deleted; // set after a bill is deleted
  const set = (k) => (e) => { const n = new URLSearchParams(sp); e.target.value ? n.set(k, e.target.value) : n.delete(k); setSp(n, { replace: true }); };

  useEffect(() => {
    const t = setTimeout(() => api.get('/invoices', { params: { q, from, to, mode } }).then((r) => { setList(r.data); setMsg(null); }).catch((e) => setMsg({ type: 'err', text: errMsg(e) })), 200);
    return () => clearTimeout(t);
  }, [q, from, to, mode, tick]);

  // Delete a bill for good (owner only). Asks for a reason and the bill number, so it cannot happen by a slip.
  const del = async (i) => {
    const reason = window.prompt(`DELETE bill ${i.invoiceNo} for good?\n\nIt disappears from invoices, sales and reports, and its pieces go back into stock. This cannot be undone.\n\nWhy is it being deleted?`);
    if (reason === null) return;
    if (reason.trim().length < 3) return setMsg({ type: 'err', text: 'Write the reason for deleting the bill.' });
    if (window.prompt(`Type the bill number ${i.invoiceNo} to confirm the delete:`)?.trim().toUpperCase() !== i.invoiceNo) return setMsg({ type: 'err', text: 'Bill number did not match. Nothing was deleted.' });
    try {
      await api.delete(`/invoices/${i._id}`, { data: { reason: reason.trim() } });
      setTick((t) => t + 1);
      setTimeout(() => setMsg({ type: 'ok', text: `Bill ${i.invoiceNo} deleted. Its pieces are back in stock.` }), 300);
    } catch (x) { setMsg({ type: 'err', text: errMsg(x) }); }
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
        {list.map((i) => <tr key={i._id} className="border-b border-paper-line"><td className="p-3 font-semibold"><Link className="text-ink-500 underline" to={`/invoices/${i._id}`}>{i.invoiceNo}</Link></td><td className="p-3">{fmtDateTime(i.createdAt, settings.timezone)}</td><td className="p-3">{i.customer?.name || 'Walk-in'}</td><td className="p-3">{i.lines.length}</td><td className="p-3">{money(i.grandTotal)}</td><td className={`p-3 font-semibold ${i.status === 'void' ? 'text-ruby' : ''}`}>{i.status === 'void' ? 'Cancelled' : 'Paid'}</td>{can('invoices.delete') && <td className="p-3 text-right"><button className="rounded-md border border-ruby px-3 py-1 text-xs font-semibold text-ruby hover:bg-ruby-soft" onClick={() => del(i)}>Delete</button></td>}</tr>)}
        {!list.length && <tr><td className="p-4 text-slate-500" colSpan={7}>No bills found.</td></tr>}
      </Table>
    </div>
  );
}
