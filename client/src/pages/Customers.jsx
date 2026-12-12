import { useEffect, useState } from 'react';
import api, { errMsg } from '../api';
import { useAuth } from '../context/AuthContext';
import { money } from '../status';
import { fmtDate } from '../format';
import { Notice, Table } from '../components/Bits';
import DeleteConfirmModal from '../components/DeleteConfirmModal';

const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const GST_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const EMPTY = { name: '', phone: '', address: '', pan: '', gstin: '', dob: '' };

export default function Customers() {
  const { can, settings } = useAuth();
  const [q, setQ] = useState('');
  const [list, setList] = useState([]);
  const [sel, setSel] = useState(null);
  const [f, setF] = useState(EMPTY);
  const [msg, setMsg] = useState(null);
  const [ed, setEd] = useState(null); // customer being edited: { _id, name, phone, address, pan, gstin, dob }
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const load = () => api.get('/customers', { params: { q } }).then((r) => setList(r.data)).catch((e) => setMsg({ type: 'err', text: errMsg(e) }));
  useEffect(() => { load(); }, [q]); // eslint-disable-line

  const add = async (e) => {
    e.preventDefault();
    const address = f.address.trim();
    const dob = f.dob.trim();
    if (!address) return setMsg({ type: 'err', text: 'Customer address is required.' });
    if (!dob) return setMsg({ type: 'err', text: 'Customer date of birth is required.' });
    const pan = f.pan.trim().toUpperCase();
    const gstin = f.gstin.trim().toUpperCase();
    if (pan && !PAN_RE.test(pan)) return setMsg({ type: 'err', text: 'PAN is not valid. Format: ABCDE1234F' });
    if (gstin && !GST_RE.test(gstin)) return setMsg({ type: 'err', text: 'GST number is not valid. It must be 15 characters.' });
    const body = { name: f.name.trim(), phone: f.phone.trim(), address, dob };
    if (pan) body.pan = pan;
    if (gstin) body.gstin = gstin;
    try { await api.post('/customers', body); setF(EMPTY); setMsg({ type: 'ok', text: 'Customer added' }); load(); }
    catch (x) { setMsg({ type: 'err', text: errMsg(x) }); }
  };

  // ---- edit ----
  const startEdit = (c) => {
    const v = {
      name: c.name || '', phone: c.phone || '', address: c.address || '',
      pan: c.pan || '', gstin: c.gstin || '', dob: c.dob ? new Date(c.dob).toISOString().slice(0, 10) : '',
    };
    setEd({ _id: c._id, ...v, orig: v });
    setMsg(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const saveEdit = async (e) => {
    e.preventDefault();
    const pan = ed.pan.trim().toUpperCase();
    const gstin = ed.gstin.trim().toUpperCase();
    if (!ed.name.trim()) return setMsg({ type: 'err', text: 'Customer name is required.' });
    if (!ed.address.trim()) return setMsg({ type: 'err', text: 'Customer address is required.' });
    if (!ed.dob.trim()) return setMsg({ type: 'err', text: 'Customer date of birth is required.' });
    if (pan && !PAN_RE.test(pan)) return setMsg({ type: 'err', text: 'PAN is not valid. Format: ABCDE1234F' });
    if (gstin && !GST_RE.test(gstin)) return setMsg({ type: 'err', text: 'GST number is not valid. It must be 15 characters.' });
    setSaving(true);
    try {
      // Only the fields that really changed are sent (an emptied field is cleared on the server).
      const now = { name: ed.name.trim(), phone: ed.phone.trim(), address: ed.address.trim(), pan, gstin, dob: ed.dob };
      const body = Object.fromEntries(Object.entries(now).filter(([k, v]) => v !== String(ed.orig[k] ?? '').trim()));
      if (!Object.keys(body).length) { setEd(null); setSaving(false); return setMsg({ type: 'ok', text: 'Nothing was changed.' }); }
      const { data } = await api.patch(`/customers/${ed._id}`, body);
      setEd(null);
      setMsg({ type: 'ok', text: `${data.name}'s details saved. New bills will use them; old bills keep the details they were made with.` });
      load();
      if (sel?.customer?._id === data._id) open(data._id);
    } catch (x) { setMsg({ type: 'err', text: errMsg(x) }); }
    finally { setSaving(false); }
  };

  const open = async (id) => { try { setSel((await api.get(`/customers/${id}`)).data); } catch (x) { setMsg({ type: 'err', text: errMsg(x) }); } };

  const remove = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await api.delete(`/customers/${deleteTarget._id}`);
      if (sel?.customer?._id === deleteTarget._id) setSel(null);
      setDeleteTarget(null);
      setMsg({ type: 'ok', text: 'Customer deleted' });
      load();
    } catch (x) { setDeleteTarget(null); setMsg({ type: 'err', text: errMsg(x) }); }
    finally { setDeleting(false); }
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-extrabold text-ink">Customers</h1>
      <p className="text-sm text-slate-600">Name, phone, address and date of birth are required. PAN and GST number are optional.</p>
      <Notice msg={msg} />
      {ed && (
        <form onSubmit={saveEdit} className="card grid gap-3 border-2 border-gold p-4 md:grid-cols-4 md:items-end">
          <div className="flex items-center justify-between md:col-span-4">
            <h2 className="font-extrabold text-ink">Edit customer</h2>
            <button type="button" className="btn-ghost !py-1" onClick={() => setEd(null)}>Cancel</button>
          </div>
          <div><label className="label" htmlFor="en">Name</label><input id="en" autoFocus required className="input" value={ed.name} onChange={(e) => setEd({ ...ed, name: e.target.value })} /></div>
          <div><label className="label" htmlFor="ep">Phone</label><input id="ep" required inputMode="tel" className="input" value={ed.phone} onChange={(e) => setEd({ ...ed, phone: e.target.value })} /></div>
          <div><label className="label" htmlFor="ed">Date of birth</label><input id="ed" type="date" required className="input" max={new Date().toISOString().slice(0, 10)} value={ed.dob} onChange={(e) => setEd({ ...ed, dob: e.target.value })} /></div>
          <div><label className="label" htmlFor="epan">PAN</label><input id="epan" maxLength={10} placeholder="ABCDE1234F" className="input uppercase" value={ed.pan} onChange={(e) => setEd({ ...ed, pan: e.target.value.toUpperCase() })} /></div>
          <div className="md:col-span-2"><label className="label" htmlFor="eg">GST number</label><input id="eg" maxLength={15} placeholder="15-character GSTIN" className="input uppercase" value={ed.gstin} onChange={(e) => setEd({ ...ed, gstin: e.target.value.toUpperCase() })} /></div>
          <div className="md:col-span-2"><label className="label" htmlFor="ea">Address</label><textarea id="ea" rows={2} required className="input" value={ed.address} onChange={(e) => setEd({ ...ed, address: e.target.value })} /></div>
          <p className="text-xs text-slate-500 md:col-span-3">Old bills are not changed. They keep the details they were made with.</p>
          <button className="btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save changes'}</button>
        </form>
      )}
      {can('customers.write') && !ed && (
        <form onSubmit={add} className="card grid gap-3 p-4 md:grid-cols-4 md:items-end">
          <div><label className="label" htmlFor="cn">Name</label><input id="cn" required className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
          <div><label className="label" htmlFor="cp">Phone</label><input id="cp" required inputMode="tel" className="input" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div>
          <div><label className="label" htmlFor="cd">Date of birth</label><input id="cd" type="date" required className="input" max={new Date().toISOString().slice(0, 10)} value={f.dob} onChange={(e) => setF({ ...f, dob: e.target.value })} /></div>
          <div><label className="label" htmlFor="cpan">PAN (optional)</label><input id="cpan" maxLength={10} placeholder="ABCDE1234F" className="input uppercase" value={f.pan} onChange={(e) => setF({ ...f, pan: e.target.value.toUpperCase() })} /></div>
          <div className="md:col-span-2"><label className="label" htmlFor="cg">GST number (optional)</label><input id="cg" maxLength={15} placeholder="15-character GSTIN" className="input uppercase" value={f.gstin} onChange={(e) => setF({ ...f, gstin: e.target.value.toUpperCase() })} /></div>
          <div className="md:col-span-2"><label className="label" htmlFor="ca">Address</label><textarea id="ca" rows={2} required className="input" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></div>
          <button className="btn-primary md:col-start-4">Add customer</button>
        </form>
      )}
      <input aria-label="Search customers" className="input !w-80" placeholder="Search name, phone, PAN or GST" value={q} onChange={(e) => setQ(e.target.value)} />
      <Table head={['Name', 'Phone', 'Date of birth', 'PAN', 'GST number', 'Address', '']} min={1000}>
        {list.map((c) => (
          <tr key={c._id} className="border-b border-paper-line">
            <td className="p-3 font-semibold">{c.name}</td>
            <td className="p-3">{c.phone}</td>
            <td className="p-3 text-slate-600">{c.dob ? fmtDate(c.dob, settings.timezone) : '—'}</td>
            <td className="p-3 font-mono text-slate-600">{c.pan || '—'}</td>
            <td className="p-3 font-mono text-slate-600">{c.gstin || '—'}</td>
            <td className="max-w-[220px] truncate p-3 text-slate-600" title={c.address || ''}>{c.address || '—'}</td>
            <td className="whitespace-nowrap p-3 text-right">
              <button className="btn-ghost !py-1" onClick={() => open(c._id)}>Details</button>
              {can('customers.write') && <button className="btn-ghost !py-1 ml-2" onClick={() => startEdit(c)}>Edit</button>}
              {can('customers.write') && (
                <button className="btn-ghost !py-1 ml-2 !text-[#9b1c1c]" onClick={() => setDeleteTarget(c)}>Delete</button>
              )}
            </td>
          </tr>
        ))}
        {!list.length && <tr><td className="p-4 text-slate-500" colSpan={7}>No customers found.</td></tr>}
      </Table>
      {sel && (
        <section className="card p-4">
          <div className="mb-2 flex items-center justify-between"><h2 className="font-extrabold text-ink">{sel.customer.name} · {sel.customer.phone}</h2><div className="flex gap-2">{can('customers.write') && <button className="btn-ghost !py-1" onClick={() => startEdit(sel.customer)}>Edit</button>}<button className="btn-ghost !py-1" onClick={() => setSel(null)}>Close</button></div></div>
          <dl className="mb-3 grid gap-x-6 gap-y-1 text-sm text-slate-600 md:grid-cols-2">
            <div><dt className="inline font-semibold">Address: </dt><dd className="inline">{sel.customer.address || '—'}</dd></div>
            <div><dt className="inline font-semibold">Date of birth: </dt><dd className="inline">{sel.customer.dob ? fmtDate(sel.customer.dob, settings.timezone) : '—'}</dd></div>
            <div><dt className="inline font-semibold">PAN: </dt><dd className="inline">{sel.customer.pan || '—'}</dd></div>
            <div><dt className="inline font-semibold">GST number: </dt><dd className="inline">{sel.customer.gstin || '—'}</dd></div>
          </dl>
          <p className="mb-2 text-sm text-slate-600">Total bought: <b>{money(sel.totalSpent)}</b> in {sel.invoices.length} bill{sel.invoices.length === 1 ? '' : 's'}</p>
          <ul className="divide-y divide-paper-line text-sm">{sel.invoices.map((i) => <li key={i._id} className="flex flex-wrap justify-between gap-2 py-2"><span><b>{i.invoiceNo}</b> <span className="text-slate-500">{fmtDate(i.createdAt, settings.timezone)}</span></span><span className="text-slate-600">{i.lines.map((l) => l.name).join(', ')}</span><b>{money(i.grandTotal)}</b></li>)}</ul>
        </section>
      )}
      <DeleteConfirmModal
        open={!!deleteTarget}
        title="Delete this customer?"
        description="The customer record will be removed from the customer list. Customers linked to bills are protected."
        details={deleteTarget && `${deleteTarget.name} · ${deleteTarget.phone}`}
        busy={deleting}
        onCancel={() => { if (!deleting) setDeleteTarget(null); }}
        onConfirm={remove}
      />
    </div>
  );
}
