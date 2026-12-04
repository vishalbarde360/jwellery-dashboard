import { useEffect, useMemo, useState } from 'react';
import api, { errMsg } from '../api';
import { useAuth } from '../context/AuthContext';
import { money } from '../status';
import { Notice, Table } from '../components/Bits';

const blankLine = { productId: '', grossWeight: '', stoneWeight: '', stoneValue: '', costPrice: '' };
const blankSup = { name: '', phone: '' };
const today = () => new Date().toISOString().slice(0, 10);
const PURCHASE_TYPES = [['fresh', 'Fresh stock'], ['old_gold', 'Old gold / exchange'], ['job_work', 'Job work']];
const typeLabel = (k) => (PURCHASE_TYPES.find(([v]) => v === k) || [k, k || ''])[1];
const supPhone = (s) => s?.phone || s?.contact || s?.mobile || '';
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '');

export default function Purchases() {
  const { can } = useAuth();
  const [list, setList] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [products, setProducts] = useState([]);
  const [supplierId, setSupplierId] = useState('');
  const [supQ, setSupQ] = useState('');
  const [newSup, setNewSup] = useState(null); // { name, phone } while the "new supplier" form is open
  const [invoiceNo, setInvoiceNo] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(today());
  const [purchaseType, setPurchaseType] = useState('fresh');
  const [lines, setLines] = useState([{ ...blankLine }]);
  const [checking, setChecking] = useState(null); // purchase being received
  const [pieces, setPieces] = useState({});
  const [msg, setMsg] = useState(null);

  const load = () => {
    api.get('/purchases').then((r) => setList(r.data)).catch((e) => setMsg({ type: 'err', text: errMsg(e) }));
    api.get('/suppliers').then((r) => setSuppliers(r.data)).catch(() => {});
  };
  useEffect(() => { load(); api.get('/products').then((r) => setProducts(r.data)).catch(() => {}); }, []);

  const chosen = suppliers.find((s) => s._id === supplierId);
  const shown = useMemo(() => {
    const q = supQ.trim().toLowerCase();
    if (!q) return suppliers;
    return suppliers.filter((s) => `${s.name || ''} ${supPhone(s)}`.toLowerCase().includes(q));
  }, [suppliers, supQ]);

  const addSupplier = async (e) => {
    e.preventDefault();
    const name = newSup.name.trim();
    const phone = newSup.phone.replace(/\D/g, '');
    if (!name) return setMsg({ type: 'err', text: 'Enter the supplier name.' });
    if (phone.length !== 10) return setMsg({ type: 'err', text: 'Contact number must be 10 digits.' });
    try {
      const r = await api.post('/suppliers', { name, phone });
      setSuppliers([...suppliers, r.data]); setSupplierId(r.data._id); setNewSup(null); setSupQ(''); setMsg({ type: 'ok', text: `Supplier ${r.data.name} added and selected.` });
    } catch (x) { setMsg({ type: 'err', text: errMsg(x) }); }
  };
  const setLine = (i, k, v) => setLines(lines.map((l, j) => (j === i ? { ...l, [k]: v } : l)));

  const saveDraft = async (e) => {
    e.preventDefault();
    if (!supplierId) return setMsg({ type: 'err', text: 'Choose a supplier first, or add a new one.' });
    try {
      await api.post('/purchases', { supplierId, invoiceNo: invoiceNo.trim(), purchaseDate, purchaseType, lines });
      setLines([{ ...blankLine }]); setInvoiceNo(''); setPurchaseDate(today()); setPurchaseType('fresh');
      setMsg({ type: 'ok', text: 'Draft saved. It does not add stock until the goods are checked and confirmed.' }); load();
    } catch (x) { setMsg({ type: 'err', text: errMsg(x) }); }
  };
  const cancel = async (id) => { try { await api.post(`/purchases/${id}/cancel`); load(); } catch (x) { setMsg({ type: 'err', text: errMsg(x) }); } };

  const startCheck = (p) => {
    setChecking(p);
    setPieces(Object.fromEntries(p.lines.map((l) => [l._id, { barcode: '', grossWeight: l.grossWeight, stoneWeight: l.stoneWeight, stoneValue: l.stoneValue, costPrice: l.costPrice }])));
  };
  const setPiece = (id, k, v) => setPieces({ ...pieces, [id]: { ...pieces[id], [k]: v } });
  const genCodes = async () => {
    try {
      const { data } = await api.post('/barcodes/generate', { count: checking.lines.length });
      const ids = checking.lines.map((l) => l._id);
      setPieces((cur) => Object.fromEntries(ids.map((id, i) => [id, { ...cur[id], barcode: data.barcodes[i] }])));
    } catch (x) { setMsg({ type: 'err', text: errMsg(x) }); }
  };
  const confirm = async () => {
    try {
      await api.post(`/purchases/${checking._id}/confirm`, { pieces: Object.entries(pieces).map(([lineId, x]) => ({ lineId, ...x })) });
      setChecking(null); setMsg({ type: 'ok', text: 'Receipt confirmed. Stock has increased.' }); load();
    } catch (x) { setMsg({ type: 'err', text: `Not confirmed. ${errMsg(x)}. No stock was added.` }); }
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-extrabold text-ink">Purchases</h1>
      <Notice msg={msg} />

      {checking && (
        <section className="card space-y-3 p-4">
          <h2 className="font-extrabold text-ink">Check goods for {checking.purchaseNo}</h2>
          <p className="text-sm text-slate-600">Weigh each piece, give it its own barcode, then confirm. All pieces enter stock together.</p>
          {checking.lines.map((l) => (
            <div key={l._id} className="grid gap-2 md:grid-cols-5 md:items-end">
              <div className="font-semibold">{l.name}</div>
              {[['barcode', 'Barcode'], ['grossWeight', 'Gross g'], ['stoneWeight', 'Stone g'], ['costPrice', 'Cost ₹']].map(([k, label]) => (
                <div key={k}><label className="label">{label}</label>
                  <input className="input" value={pieces[l._id]?.[k] ?? ''} onChange={(e) => setPiece(l._id, k, e.target.value)} /></div>
              ))}
            </div>
          ))}
          <div className="flex gap-2"><button className="btn-ghost" onClick={genCodes}>Generate barcodes</button><button className="btn-gold" onClick={confirm}>Confirm receipt</button><button className="btn-ghost" onClick={() => setChecking(null)}>Back</button></div>
        </section>
      )}

      {can('purchases.draft') && (
        <>
          {/* ───── Step 1: supplier (existing list or new) ───── */}
          <section className="card space-y-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-extrabold text-ink">Supplier</h2>
              {!newSup && <button type="button" className="btn-ghost" onClick={() => setNewSup({ ...blankSup })}>+ New supplier</button>}
            </div>

            {newSup ? (
              <form onSubmit={addSupplier} className="space-y-3">
                <div className="grid gap-3 md:grid-cols-2">
                  <div><label className="label" htmlFor="sn">Supplier name</label>
                    <input id="sn" required className="input" value={newSup.name} onChange={(e) => setNewSup({ ...newSup, name: e.target.value })} /></div>
                  <div><label className="label" htmlFor="sc">Contact number</label>
                    <input id="sc" required className="input" inputMode="tel" maxLength={10} placeholder="10-digit mobile number" value={newSup.phone} onChange={(e) => setNewSup({ ...newSup, phone: e.target.value.replace(/\D/g, '') })} /></div>
                </div>
                <div className="flex gap-2"><button className="btn-primary">Save supplier</button><button type="button" className="btn-ghost" onClick={() => setNewSup(null)}>Cancel</button></div>
              </form>
            ) : (
              <>
                {chosen && (
                  <div className="flex items-center justify-between rounded-lg bg-paper-line/40 p-3 text-sm">
                    <div><span className="font-bold">{chosen.name}</span>{supPhone(chosen) && <span className="ml-2 text-slate-600">{supPhone(chosen)}</span>}</div>
                    <button type="button" className="text-xs font-semibold underline" onClick={() => setSupplierId('')}>Change</button>
                  </div>
                )}
                {!chosen && (
                  <>
                    <input aria-label="Search suppliers" className="input" placeholder="Search previous suppliers by name or number" value={supQ} onChange={(e) => setSupQ(e.target.value)} />
                    <div className="max-h-56 overflow-y-auto rounded-lg border border-paper-line">
                      {shown.map((s) => (
                        <button key={s._id} type="button" className="flex w-full items-center justify-between border-b border-paper-line p-3 text-left text-sm last:border-b-0 hover:bg-paper-line/40" onClick={() => setSupplierId(s._id)}>
                          <span className="font-semibold">{s.name}</span><span className="text-slate-600">{supPhone(s)}</span>
                        </button>
                      ))}
                      {!shown.length && <div className="p-3 text-sm text-slate-500">{suppliers.length ? 'No supplier matches. Use "+ New supplier".' : 'No suppliers yet. Use "+ New supplier".'}</div>}
                    </div>
                  </>
                )}
              </>
            )}
          </section>

          {/* ───── Step 2: purchase details and pieces ───── */}
          <form onSubmit={saveDraft} className="card space-y-3 p-4">
            <h2 className="font-extrabold text-ink">New draft purchase</h2>
            <div className="grid gap-3 md:grid-cols-3">
              <div><label className="label" htmlFor="inv">Invoice number</label>
                <input id="inv" required className="input" value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} /></div>
              <div><label className="label" htmlFor="pd">Date</label>
                <input id="pd" type="date" required className="input" max={today()} value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} /></div>
              <div><label className="label" htmlFor="pt">Purchase type</label>
                <select id="pt" className="input" value={purchaseType} onChange={(e) => setPurchaseType(e.target.value)}>
                  {PURCHASE_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select></div>
            </div>
            {lines.map((l, i) => (
              <div key={i} className="grid gap-2 md:grid-cols-5 md:items-end">
                <div><label className="label">Product</label>
                  <select required className="input" value={l.productId} onChange={(e) => setLine(i, 'productId', e.target.value)}>
                    <option value="">Choose</option>{products.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
                  </select></div>
                {[['grossWeight', 'Expected gross g'], ['stoneWeight', 'Stone g'], ['stoneValue', 'Stone value ₹'], ['costPrice', 'Cost ₹']].map(([k, label]) => (
                  <div key={k}><label className="label">{label}</label><input className="input" inputMode="decimal" value={l[k]} onChange={(e) => setLine(i, k, e.target.value)} /></div>
                ))}
              </div>
            ))}
            <div className="flex gap-2"><button type="button" className="btn-ghost" onClick={() => setLines([...lines, { ...blankLine }])}>Add another piece</button><button className="btn-primary">Save draft</button></div>
          </form>
        </>
      )}

      <Table head={['Purchase', 'Date', 'Invoice', 'Type', 'Supplier', 'Pieces', 'Cost', 'Status', '']}>
        {list.map((p) => (
          <tr key={p._id} className="border-b border-paper-line">
            <td className="p-3 font-semibold">{p.purchaseNo}</td>
            <td className="p-3">{fmtDate(p.purchaseDate || p.createdAt)}</td>
            <td className="p-3">{p.invoiceNo || ''}</td>
            <td className="p-3">{typeLabel(p.purchaseType)}</td>
            <td className="p-3">{p.supplier?.name}{supPhone(p.supplier) && <div className="text-xs text-slate-500">{supPhone(p.supplier)}</div>}</td>
            <td className="p-3">{p.lines.length}</td>
            <td className="p-3">{money(p.totalCost)}</td>
            <td className="p-3 capitalize">{p.status}</td>
            <td className="p-3 text-right">
              {p.status === 'draft' && can('stock.receive') && <button className="btn-primary !px-3 !py-1" onClick={() => startCheck(p)}>Check and receive</button>}
              {p.status === 'draft' && can('purchases.draft') && <button className="ml-2 text-xs font-semibold text-ruby underline" onClick={() => cancel(p._id)}>Cancel</button>}
            </td>
          </tr>
        ))}
        {!list.length && <tr><td className="p-4 text-slate-500" colSpan={9}>No purchases yet.</td></tr>}
      </Table>
    </div>
  );
}
