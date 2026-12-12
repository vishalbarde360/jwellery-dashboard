import { useEffect, useMemo, useState } from 'react';
import api, { errMsg } from '../api';
import { useAuth } from '../context/AuthContext';
import { fmtDate } from '../format';
import { money } from '../status';
import { Notice, Table } from '../components/Bits';
import DeleteConfirmModal from '../components/DeleteConfirmModal';

const EMPTY = { name: '', phone: '', gstin: '', address: '' };
const phoneOf = (supplier) => supplier?.phone || '—';
const dateOf = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : fmtDate(date);
};

export default function Suppliers() {
  const { can } = useAuth();
  const canManage = can('purchases.draft');
  const [list, setList] = useState([]);
  const [query, setQuery] = useState('');
  const [detail, setDetail] = useState(null);
  const [editing, setEditing] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteError, setDeleteError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState(null);

  const load = async () => {
    try { setList((await api.get('/suppliers')).data); }
    catch (e) { setMsg({ type: 'err', text: errMsg(e) }); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []); // eslint-disable-line

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter((s) => `${s.name || ''} ${s.phone || ''} ${s.gstin || ''} ${s.address || ''}`.toLowerCase().includes(q));
  }, [list, query]);

  const openDetails = async (supplier) => {
    setDetail({ loading: true, supplier });
    setEditing(null);
    if (!supplier?._id) {
      setDetail({ supplier, purchases: [], purchaseCount: 0, noDetails: true });
      return;
    }
    try {
      const { data } = await api.get(`/suppliers/${supplier._id}`);
      const currentSupplier = data?.supplier || supplier;
      const purchases = Array.isArray(data?.purchases) ? data.purchases : [];
      const hasProfileDetails = Boolean(currentSupplier?.phone || currentSupplier?.gstin || currentSupplier?.address);
      setDetail({
        ...data,
        supplier: currentSupplier,
        purchases,
        purchaseCount: Number(data?.purchaseCount) || purchases.length,
        confirmedPurchaseTotal: Number(data?.confirmedPurchaseTotal) || 0,
        noDetails: !hasProfileDetails && purchases.length === 0,
      });
    } catch (e) {
      setDetail({ supplier, purchases: [], purchaseCount: 0, error: errMsg(e) });
    }
  };

  const startEdit = (supplier) => {
    setEditing({ _id: supplier._id, name: supplier.name || '', phone: supplier.phone || '', gstin: supplier.gstin || '', address: supplier.address || '' });
    setDetail(null);
    setMsg(null);
  };

  const saveEdit = async (event) => {
    event.preventDefault();
    if (!editing?.name.trim()) return setMsg({ type: 'err', text: 'Enter the supplier name.' });
    if (editing.phone && !/^\d{10}$/.test(editing.phone)) return setMsg({ type: 'err', text: 'Contact number must be 10 digits.' });
    setBusy(true);
    try {
      const { data } = await api.patch(`/suppliers/${editing._id}`, {
        name: editing.name.trim(), phone: editing.phone.trim(), gstin: editing.gstin.trim().toUpperCase(), address: editing.address.trim(),
      });
      setEditing(null);
      setMsg({ type: 'ok', text: `${data.name}'s details saved.` });
      await load();
      if (detail?.supplier?._id === data._id) await openDetails(data);
    } catch (e) { setMsg({ type: 'err', text: errMsg(e) }); }
    finally { setBusy(false); }
  };

  const removeSupplier = async () => {
    if (!deleteTarget || busy) return;
    setBusy(true);
    setDeleteError('');
    try {
      await api.delete(`/suppliers/${deleteTarget._id}`);
      if (detail?.supplier?._id === deleteTarget._id) setDetail(null);
      setDeleteTarget(null);
      setMsg({ type: 'ok', text: 'Supplier deleted.' });
      await load();
    } catch (e) { setDeleteError(errMsg(e)); }
    finally { setBusy(false); }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-extrabold text-ink">Suppliers</h1>
        <p className="mt-1 text-sm text-slate-600">View supplier details and purchase history, or update their contact information.</p>
      </div>
      <Notice msg={msg} />

      {editing && (
        <form onSubmit={saveEdit} className="card grid gap-3 border-2 border-gold p-4 md:grid-cols-2">
          <div className="flex items-center justify-between md:col-span-2">
            <h2 className="font-extrabold text-ink">Edit supplier</h2>
            <button type="button" className="btn-ghost !py-1" onClick={() => setEditing(null)} disabled={busy}>Cancel</button>
          </div>
          <div><label className="label" htmlFor="supplier-name">Supplier name</label><input id="supplier-name" autoFocus required className="input" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></div>
          <div><label className="label" htmlFor="supplier-phone">Contact number</label><input id="supplier-phone" inputMode="tel" maxLength={10} className="input" placeholder="10-digit mobile number" value={editing.phone} onChange={(e) => setEditing({ ...editing, phone: e.target.value.replace(/\D/g, '') })} /></div>
          <div><label className="label" htmlFor="supplier-gstin">GSTIN</label><input id="supplier-gstin" maxLength={15} className="input uppercase" value={editing.gstin} onChange={(e) => setEditing({ ...editing, gstin: e.target.value.toUpperCase() })} /></div>
          <div><label className="label" htmlFor="supplier-address">Address</label><textarea id="supplier-address" rows={2} className="input" value={editing.address} onChange={(e) => setEditing({ ...editing, address: e.target.value })} /></div>
          <div className="flex justify-end md:col-span-2"><button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button></div>
        </form>
      )}

      <div className="card flex flex-wrap items-end justify-between gap-3 p-4">
        <div className="w-full sm:max-w-md"><label className="label" htmlFor="supplier-search">Search suppliers</label><input id="supplier-search" className="input" placeholder="Name, phone, GSTIN or address" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
        <p className="text-sm text-slate-600">Showing {shown.length} of {list.length} suppliers</p>
      </div>

      <Table head={['Supplier', 'Contact', 'GSTIN', 'Address', 'Added', 'Actions']} min={960}>
        {shown.map((s) => (
          <tr key={s._id} className="border-b border-paper-line">
            <td className="p-3 font-semibold">{s.name}</td>
            <td className="p-3">{phoneOf(s)}</td>
            <td className="p-3 font-mono text-xs">{s.gstin || '—'}</td>
            <td className="max-w-[260px] truncate p-3" title={s.address || ''}>{s.address || '—'}</td>
            <td className="p-3 text-slate-600">{dateOf(s.createdAt)}</td>
            <td className="whitespace-nowrap p-3 text-right">
              <button type="button" className="btn-ghost !py-1" onClick={() => openDetails(s)}>Details</button>
              {canManage && <button type="button" className="btn-ghost ml-1 !py-1" onClick={() => startEdit(s)}>Edit</button>}
              {canManage && <button type="button" className="btn-ghost ml-1 !py-1 !text-ruby" onClick={() => { setDeleteTarget(s); setDeleteError(''); }}>Delete</button>}
            </td>
          </tr>
        ))}
        {!shown.length && <tr><td className="p-4 text-slate-500" colSpan={6}>{loading ? 'Loading suppliers…' : list.length ? 'No suppliers match your search.' : 'No suppliers have been added yet. Add one from Purchases.'}</td></tr>}
      </Table>

      {detail && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center overflow-y-auto bg-slate-950/55 p-4 backdrop-blur-sm" onMouseDown={(event) => { if (event.target === event.currentTarget) setDetail(null); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="supplier-details-title" className="my-auto max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-white/80 bg-white p-5 shadow-2xl sm:p-6">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div><h2 id="supplier-details-title" className="text-xl font-extrabold text-ink">{detail.supplier?.name || 'Supplier details'}</h2><p className="text-sm text-slate-500">Supplier profile and purchase history</p></div>
              <div className="flex shrink-0 gap-2">
                {!detail.loading && !detail.error && detail.supplier && canManage && <button type="button" className="btn-ghost !py-1" onClick={() => startEdit(detail.supplier)}>Edit details</button>}
                <button type="button" className="btn-ghost !py-1" onClick={() => setDetail(null)}>Close</button>
              </div>
            </div>
            {detail.loading ? <p className="rounded-xl bg-paper/70 p-5 text-center text-sm text-slate-500">Loading supplier details…</p> : detail.error ? (
              <div className="rounded-xl border border-ruby/20 bg-ruby-soft p-5 text-center">
                <h3 className="font-bold text-ruby">No details available</h3>
                <p className="mt-1 text-sm text-ruby">{detail.error}</p>
              </div>
            ) : detail.noDetails || !detail.supplier ? (
              <div className="rounded-xl border border-dashed border-paper-line bg-paper/70 p-8 text-center">
                <h3 className="font-bold text-ink">No details available</h3>
                <p className="mt-1 text-sm text-slate-500">Contact details and purchase history have not been saved for this supplier.</p>
              </div>
            ) : (
              <div className="space-y-4">
                <dl className="grid gap-3 rounded-xl bg-paper/70 p-4 text-sm sm:grid-cols-2">
                  <div><dt className="font-semibold text-slate-500">Contact number</dt><dd className="mt-0.5 text-ink">{phoneOf(detail.supplier)}</dd></div>
                  <div><dt className="font-semibold text-slate-500">GSTIN</dt><dd className="mt-0.5 font-mono text-ink">{detail.supplier.gstin || '—'}</dd></div>
                  <div className="sm:col-span-2"><dt className="font-semibold text-slate-500">Address</dt><dd className="mt-0.5 text-ink">{detail.supplier.address || '—'}</dd></div>
                  <div><dt className="font-semibold text-slate-500">Purchase records</dt><dd className="mt-0.5 text-ink">{detail.purchaseCount}</dd></div>
                  <div><dt className="font-semibold text-slate-500">Confirmed purchase total</dt><dd className="mt-0.5 font-bold text-ink">{money(detail.confirmedPurchaseTotal)}</dd></div>
                </dl>
                <div>
                  <h3 className="mb-2 font-bold text-ink">Recent purchases</h3>
                  <Table head={['Purchase', 'Supplier invoice', 'Date', 'Pieces', 'Cost', 'Status']} min={700}>
                    {(detail.purchases || []).map((p) => (
                      <tr key={p._id} className="border-b border-paper-line">
                        <td className="p-3 font-semibold">{p.purchaseNo || '—'}</td><td className="p-3">{p.invoiceNo || '—'}</td>
                        <td className="p-3">{dateOf(p.purchaseDate || p.createdAt)}</td>
                        <td className="p-3">{(Array.isArray(p.lines) ? p.lines : []).reduce((sum, line) => sum + (Number(line.quantity) || 1), 0)}</td>
                        <td className="p-3">{money(p.totalCost)}</td><td className="p-3 capitalize">{p.status || '—'}</td>
                      </tr>
                    ))}
                    {!detail.purchases?.length && <tr><td className="p-4 text-slate-500" colSpan={6}>No purchases are linked to this supplier.</td></tr>}
                  </Table>
                  {detail.purchaseCount > (detail.purchases || []).length && <p className="mt-2 text-xs text-slate-500">Showing the latest 50 of {detail.purchaseCount} purchase records.</p>}
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      <DeleteConfirmModal
        open={!!deleteTarget}
        title="Delete this supplier?"
        description="Suppliers linked to any purchase record are protected so purchase history remains intact."
        details={deleteTarget && `${deleteTarget.name} · ${phoneOf(deleteTarget)}`}
        error={deleteError}
        busy={busy}
        onCancel={() => { if (!busy) { setDeleteTarget(null); setDeleteError(''); } }}
        onConfirm={removeSupplier}
      />
    </div>
  );
}
