import { useEffect, useState } from 'react';
import api, { errMsg } from '../api';
import { useAuth } from '../context/AuthContext';
import { money } from '../status';
import { fmtDate } from '../format';
import { Notice, Table } from '../components/Bits';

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
  const load = () => api.get('/customers', { params: { q } }).then((r) => setList(r.data)).catch((e) => setMsg({ type: 'err', text: errMsg(e) }));
  useEffect(() => { load(); }, [q]); // eslint-disable-line

  const add = async (e) => {
    e.preventDefault();
    const pan = f.pan.trim().toUpperCase();
    const gstin = f.gstin.trim().toUpperCase();
    if (pan && !PAN_RE.test(pan)) return setMsg({ type: 'err', text: 'PAN is not valid. Format: ABCDE1234F' });
    if (gstin && !GST_RE.test(gstin)) return setMsg({ type: 'err', text: 'GST number is not valid. It must be 15 characters.' });
    const body = { name: f.name.trim(), phone: f.phone.trim() };
    if (f.address.trim()) body.address = f.address.trim();
    if (pan) body.pan = pan;
    if (gstin) body.gstin = gstin;
    if (f.dob) body.dob = f.dob;
    try { await api.post('/customers', body); setF(EMPTY); setMsg({ type: 'ok', text: 'Customer added' }); load(); }
    catch (x) { setMsg({ type: 'err', text: errMsg(x) }); }
  };

  const open = async (id) => { try { setSel((await api.get(`/customers/${id}`)).data); } catch (x) { setMsg({ type: 'err', text: errMsg(x) }); } };

  const remove = async (c) => {
    if (!window.confirm(`Delete customer "${c.name}" (${c.phone})? This cannot be undone.`)) return;
    try {
      await api.delete(`/customers/${c._id}`);
      if (sel?.customer?._id === c._id) setSel(null);
      setMsg({ type: 'ok', text: 'Customer deleted' });
      load();
    } catch (x) { setMsg({ type: 'err', text: errMsg(x) }); }
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-extrabold text-ink">Customers</h1>
      <p className="text-sm text-slate-600">Name and phone are required. Address, PAN, GST number and date of birth are optional.</p>
      <Notice msg={msg} />
      {can('customers.write') && (
        <form onSubmit={add} className="card grid gap-3 p-4 md:grid-cols-4 md:items-end">
          <div><label className="label" htmlFor="cn">Name</label><input id="cn" required className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
          <div><label className="label" htmlFor="cp">Phone</label><input id="cp" required inputMode="tel" className="input" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div>
          <div><label className="label" htmlFor="cd">Date of birth (optional)</label><input id="cd" type="date" className="input" max={new Date().toISOString().slice(0, 10)} value={f.dob} onChange={(e) => setF({ ...f, dob: e.target.value })} /></div>
          <div><label className="label" htmlFor="cpan">PAN (optional)</label><input id="cpan" maxLength={10} placeholder="ABCDE1234F" className="input uppercase" value={f.pan} onChange={(e) => setF({ ...f, pan: e.target.value.toUpperCase() })} /></div>
          <div className="md:col-span-2"><label className="label" htmlFor="cg">GST number (optional)</label><input id="cg" maxLength={15} placeholder="15-character GSTIN" className="input uppercase" value={f.gstin} onChange={(e) => setF({ ...f, gstin: e.target.value.toUpperCase() })} /></div>
          <div className="md:col-span-2"><label className="label" htmlFor="ca">Address (optional)</label><textarea id="ca" rows={2} className="input" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></div>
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
              {can('customers.write') && (
                <button className="btn-ghost !py-1 ml-2 !text-[#9b1c1c]" onClick={() => remove(c)}>Delete</button>
              )}
            </td>
          </tr>
        ))}
        {!list.length && <tr><td className="p-4 text-slate-500" colSpan={7}>No customers found.</td></tr>}
      </Table>
      {sel && (
        <section className="card p-4">
          <div className="mb-2 flex items-center justify-between"><h2 className="font-extrabold text-ink">{sel.customer.name} · {sel.customer.phone}</h2><button className="btn-ghost !py-1" onClick={() => setSel(null)}>Close</button></div>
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
    </div>
  );
}
