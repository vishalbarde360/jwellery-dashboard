import { useEffect, useMemo, useState } from 'react';
import api, { errMsg } from '../api';
import { useAuth } from '../context/AuthContext';
import { money } from '../status';
import { Notice, Table } from '../components/Bits';

// Must match the server: routes/purchases.js and models/Purchase.js
const METALS = [['gold', 'Gold'], ['silver', 'Silver'], ['artificial', 'Artificial']];
const PURITY_OPTS = {
  gold: [['24K', '24K'], ['22K', '22K'], ['20K', '20K'], ['18K', '18K'], ['14K', '14K']],
  silver: [['60', 'S 60 Stamp'], ['70', 'S 70 Stamp'], ['91', 'S 91 Stamp'], ['925', 'S 92.5 Sterling Silver'], ['999', 'S 99.99 Silver']],
};
const DEFAULT_PURITY = { gold: '22K', silver: '925', artificial: '' };
const PURCHASE_TYPES = [['fresh', 'Fresh stock'], ['old_gold', 'Old gold / exchange'], ['job_work', 'Job work']];
const MAX_QTY = 500;

const blankLine = () => ({ metal: 'gold', name: '', purity: DEFAULT_PURITY.gold, grossWeight: '', netWeight: '', costPrice: '', quantity: '1' });
const blankSup = { name: '', phone: '', address: '' };
// Local date (not UTC), so the date is right in India before 5:30 am too.
const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const typeLabel = (k) => (PURCHASE_TYPES.find(([v]) => v === k) || [k, k || ''])[1];
const supPhone = (s) => s?.phone || s?.contact || s?.mobile || '';
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '');
const qtyOf = (l) => Math.max(parseInt(l.quantity, 10) || 1, 1); // old drafts have no quantity: one piece
const pieceCount = (p) => (p.lines || []).reduce((t, l) => t + qtyOf(l), 0);
const stoneOf = (gross, net) => {
  const g = Number(gross); const n = Number(net);
  if (!(g > 0) || !(n > 0) || n > g) return '';
  return (Math.round((g - n) * 1000) / 1000).toString();
};

export default function Purchases() {
  const { can } = useAuth();
  const [list, setList] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [productNames, setProductNames] = useState([]);
  const [supplierId, setSupplierId] = useState('');
  const [supQ, setSupQ] = useState('');
  const [newSup, setNewSup] = useState(null); // { name, phone } while the "new supplier" form is open
  const [invoiceNo, setInvoiceNo] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(today());
  const [purchaseType, setPurchaseType] = useState('fresh');
  const [lines, setLines] = useState([blankLine()]);
  const [checking, setChecking] = useState(null); // purchase being received
  const [pieces, setPieces] = useState([]); // one row per physical piece
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  const load = () => {
    api.get('/purchases').then((r) => setList(r.data)).catch((e) => setMsg({ type: 'err', text: errMsg(e) }));
    api.get('/suppliers').then((r) => setSuppliers(r.data)).catch(() => {});
  };
  useEffect(() => {
    load();
    // Only used for name suggestions. Not every role can read products, so a failure is ignored.
    api.get('/products').then((r) => setProductNames([...new Set((r.data || []).map((p) => p.name).filter(Boolean))])).catch(() => {});
  }, []);

  const chosen = suppliers.find((s) => s._id === supplierId);
  const shown = useMemo(() => {
    const q = supQ.trim().toLowerCase();
    if (!q) return suppliers;
    return suppliers.filter((s) => `${s.name || ''} ${supPhone(s)} ${s.address || ''}`.toLowerCase().includes(q));
  }, [suppliers, supQ]);

  const draftTotal = lines.reduce((t, l) => t + (Number(l.costPrice) || 0) * (parseInt(l.quantity, 10) || 0), 0);

  /* ───── Supplier ───── */
  const addSupplier = async (e) => {
    e.preventDefault();
    const name = newSup.name.trim();
    const phone = newSup.phone.replace(/\D/g, '');
    if (!name) return setMsg({ type: 'err', text: 'Enter the supplier name.' });
    const address = newSup.address.trim();
    if (phone.length !== 10) return setMsg({ type: 'err', text: 'Contact number must be 10 digits.' });
    if (!address) return setMsg({ type: 'err', text: 'Enter the supplier address.' });
    try {
      const r = await api.post('/suppliers', { name, phone, address });
      setSuppliers([...suppliers, r.data].sort((a, b) => a.name.localeCompare(b.name)));
      setSupplierId(r.data._id); setNewSup(null); setSupQ('');
      setMsg({ type: 'ok', text: `Supplier ${r.data.name} added and selected.` });
    } catch (x) { setMsg({ type: 'err', text: errMsg(x) }); }
  };

  /* ───── Draft lines ───── */
  const setLine = (i, k, v) => setLines((cur) => cur.map((l, j) => {
    if (j !== i) return l;
    const next = { ...l, [k]: v };
    if (k === 'metal') next.purity = DEFAULT_PURITY[v] || '';
    return next;
  }));
  const removeLine = (i) => setLines((cur) => (cur.length > 1 ? cur.filter((_, j) => j !== i) : cur));

  const checkLines = () => {
    for (const [i, l] of lines.entries()) {
      const at = `Piece ${i + 1}`;
      const gross = Number(l.grossWeight); const net = Number(l.netWeight); const q = Number(l.quantity);
      if (!l.name.trim()) return `${at}: enter the product name.`;
      if (l.metal !== 'artificial' && !l.purity) return `${at}: choose the purity.`;
      if (!(gross > 0)) return `${at}: enter the actual weight.`;
      if (!(net > 0)) return `${at}: enter the net weight.`;
      if (net > gross) return `${at}: net weight cannot be more than the actual weight.`;
      if (!Number.isInteger(q) || q < 1 || q > MAX_QTY) return `${at}: quantity must be a whole number from 1 to ${MAX_QTY}.`;
      if (l.costPrice !== '' && !(Number(l.costPrice) >= 0)) return `${at}: enter a valid cost.`;
    }
    return null;
  };

  const saveDraft = async (e) => {
    e.preventDefault();
    if (!supplierId) return setMsg({ type: 'err', text: 'Choose a supplier first, or add a new one.' });
    if (!invoiceNo.trim()) return setMsg({ type: 'err', text: 'Enter the invoice number.' });
    const bad = checkLines();
    if (bad) return setMsg({ type: 'err', text: bad });
    setBusy(true);
    try {
      const body = lines.map((l) => ({
        metal: l.metal,
        name: l.name.trim(),
        purity: l.metal === 'artificial' ? '' : l.purity,
        grossWeight: Number(l.grossWeight),
        netWeight: Number(l.netWeight),
        stoneWeight: Number(stoneOf(l.grossWeight, l.netWeight)) || 0,
        costPrice: l.costPrice === '' ? 0 : Number(l.costPrice),
        quantity: Number(l.quantity),
      }));
      await api.post('/purchases', { supplierId, invoiceNo: invoiceNo.trim(), purchaseDate, purchaseType, lines: body });
      setLines([blankLine()]); setInvoiceNo(''); setPurchaseDate(today()); setPurchaseType('fresh');
      setMsg({ type: 'ok', text: 'Draft saved. It does not add stock until the goods are checked and confirmed.' }); load();
    } catch (x) { setMsg({ type: 'err', text: errMsg(x) }); }
    finally { setBusy(false); }
  };

  const cancel = async (id) => {
    if (!window.confirm('Cancel this draft purchase?')) return;
    try { await api.post(`/purchases/${id}/cancel`); load(); } catch (x) { setMsg({ type: 'err', text: errMsg(x) }); }
  };

  /* ───── Check and receive ───── */
  const startCheck = (p) => {
    setChecking(p);
    // A line with quantity 3 becomes 3 rows, each needing its own barcode.
    const rows = [];
    p.lines.forEach((l) => {
      const net = l.netWeight ?? (Number(l.grossWeight) - (Number(l.stoneWeight) || 0));
      for (let n = 0; n < qtyOf(l); n += 1) {
        rows.push({
          key: `${l._id}-${n}`, lineId: l._id, label: `${l.name || 'Piece'}${l.purity ? ` ${l.purity}` : ''}${qtyOf(l) > 1 ? ` (${n + 1}/${qtyOf(l)})` : ''}`,
          barcode: '', grossWeight: String(l.grossWeight ?? ''), netWeight: String(net ?? ''), costPrice: String(l.costPrice ?? 0),
        });
      }
    });
    setPieces(rows);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const setPiece = (i, k, v) => setPieces((cur) => cur.map((x, j) => (j === i ? { ...x, [k]: v } : x)));

  const genCodes = async () => {
    const empty = pieces.map((x, i) => (x.barcode.trim() ? -1 : i)).filter((i) => i >= 0);
    if (!empty.length) return setMsg({ type: 'ok', text: 'Every piece already has a barcode.' });
    try {
      const { data } = await api.post('/barcodes/generate', { count: empty.length });
      setPieces((cur) => cur.map((x, i) => { const at = empty.indexOf(i); return at >= 0 ? { ...x, barcode: data.barcodes[at] } : x; }));
    } catch (x) { setMsg({ type: 'err', text: errMsg(x) }); }
  };

  const confirm = async () => {
    const codes = pieces.map((x) => x.barcode.trim());
    if (codes.some((c) => !c)) return setMsg({ type: 'err', text: 'Every piece needs a barcode. Use "Generate barcodes" or type them.' });
    if (new Set(codes).size !== codes.length) return setMsg({ type: 'err', text: 'Two pieces have the same barcode.' });
    for (const x of pieces) {
      const g = Number(x.grossWeight); const n = Number(x.netWeight);
      if (!(g > 0) || !(n > 0) || n > g) return setMsg({ type: 'err', text: `Check the weights for ${x.label}.` });
    }
    setBusy(true);
    try {
      await api.post(`/purchases/${checking._id}/confirm`, {
        pieces: pieces.map((x) => ({
          lineId: x.lineId,
          barcode: x.barcode.trim(),
          grossWeight: Number(x.grossWeight),
          netWeight: Number(x.netWeight),
          stoneWeight: Number(stoneOf(x.grossWeight, x.netWeight)) || 0,
          costPrice: x.costPrice === '' ? 0 : Number(x.costPrice),
        })),
      });
      setChecking(null); setPieces([]);
      setMsg({ type: 'ok', text: `Receipt confirmed. ${pieces.length} piece(s) added to stock.` }); load();
    } catch (x) { setMsg({ type: 'err', text: `Not confirmed. ${errMsg(x)}. No stock was added.` }); }
    finally { setBusy(false); }
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-extrabold text-ink">Purchases</h1>
      <Notice msg={msg} />

      {checking && (
        <section className="card space-y-3 p-4">
          <h2 className="font-extrabold text-ink">Check goods for {checking.purchaseNo}</h2>
          <p className="text-sm text-slate-600">
            Weigh each piece, give it its own barcode, then confirm. All {pieces.length} piece(s) enter stock together. Stone weight = actual weight − net weight.
          </p>
          {pieces.map((x, i) => (
            <div key={x.key} className="grid gap-2 border-b border-paper-line pb-3 md:grid-cols-6 md:items-end">
              <div className="font-semibold md:pb-2">{x.label}</div>
              <div><label className="label">Barcode</label>
                <input className="input" value={x.barcode} onChange={(e) => setPiece(i, 'barcode', e.target.value)} /></div>
              <div><label className="label">Actual (gross) g</label>
                <input className="input" inputMode="decimal" value={x.grossWeight} onChange={(e) => setPiece(i, 'grossWeight', e.target.value)} /></div>
              <div><label className="label">Net g</label>
                <input className="input" inputMode="decimal" value={x.netWeight} onChange={(e) => setPiece(i, 'netWeight', e.target.value)} /></div>
              <div><label className="label">Stone g</label>
                <input className="input bg-paper-line/30" readOnly tabIndex={-1} value={stoneOf(x.grossWeight, x.netWeight)} /></div>
              <div><label className="label">Cost ₹</label>
                <input className="input" inputMode="decimal" value={x.costPrice} onChange={(e) => setPiece(i, 'costPrice', e.target.value)} /></div>
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-ghost" onClick={genCodes}>Generate barcodes</button>
            <button type="button" className="btn-gold" disabled={busy} onClick={confirm}>{busy ? 'Confirming…' : 'Confirm receipt'}</button>
            <button type="button" className="btn-ghost" onClick={() => { setChecking(null); setPieces([]); }}>Back</button>
          </div>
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
                  <div className="md:col-span-2"><label className="label" htmlFor="sa">Address</label>
                    <textarea id="sa" required rows={2} className="input" placeholder="Shop / building, street, city, PIN code" value={newSup.address} onChange={(e) => setNewSup({ ...newSup, address: e.target.value })} /></div>
                </div>
                <div className="flex gap-2"><button className="btn-primary">Save supplier</button><button type="button" className="btn-ghost" onClick={() => setNewSup(null)}>Cancel</button></div>
              </form>
            ) : (
              <>
                {chosen && (
                  <div className="flex items-center justify-between rounded-lg bg-paper-line/40 p-3 text-sm">
                    <div><span className="font-bold">{chosen.name}</span>{supPhone(chosen) && <span className="ml-2 text-slate-600">{supPhone(chosen)}</span>}
                      {chosen.address && <div className="text-xs text-slate-500">{chosen.address}</div>}</div>
                    <button type="button" className="text-xs font-semibold underline" onClick={() => setSupplierId('')}>Change</button>
                  </div>
                )}
                {!chosen && (
                  <>
                    <input aria-label="Search suppliers" className="input" placeholder="Search previous suppliers by name or number" value={supQ} onChange={(e) => setSupQ(e.target.value)} />
                    <div className="max-h-56 overflow-y-auto rounded-lg border border-paper-line">
                      {shown.map((s) => (
                        <button key={s._id} type="button" className="flex w-full items-center justify-between border-b border-paper-line p-3 text-left text-sm last:border-b-0 hover:bg-paper-line/40" onClick={() => setSupplierId(s._id)}>
                          <span><span className="font-semibold">{s.name}</span>{s.address && <span className="block text-xs text-slate-500">{s.address}</span>}</span><span className="shrink-0 text-slate-600">{supPhone(s)}</span>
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

            <datalist id="product-names">{productNames.map((n) => <option key={n} value={n} />)}</datalist>

            {lines.map((l, i) => {
              const artificial = l.metal === 'artificial';
              return (
                <div key={i} className="space-y-2 rounded-lg border border-paper-line p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-ink">Piece {i + 1}</span>
                    {lines.length > 1 && <button type="button" className="text-xs font-semibold text-ruby underline" onClick={() => removeLine(i)}>Remove</button>}
                  </div>
                  <div className="grid gap-2 md:grid-cols-4">
                    <div><label className="label">Metal</label>
                      <select className="input" value={l.metal} onChange={(e) => setLine(i, 'metal', e.target.value)}>
                        {METALS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}
                      </select></div>
                    <div className="md:col-span-2"><label className="label">Product name</label>
                      <input required className="input" list="product-names" placeholder="e.g. Ladies ring" value={l.name} onChange={(e) => setLine(i, 'name', e.target.value)} /></div>
                    <div><label className="label">Purity</label>
                      {artificial
                        ? <input className="input bg-paper-line/30" readOnly tabIndex={-1} value="Not needed" />
                        : <select required className="input" value={l.purity} onChange={(e) => setLine(i, 'purity', e.target.value)}>
                            {(PURITY_OPTS[l.metal] || []).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                          </select>}
                    </div>
                  </div>
                  <div className="grid gap-2 md:grid-cols-5">
                    <div><label className="label">Actual weight g</label>
                      <input required className="input" inputMode="decimal" value={l.grossWeight} onChange={(e) => setLine(i, 'grossWeight', e.target.value)} /></div>
                    <div><label className="label">Net weight g</label>
                      <input required className="input" inputMode="decimal" value={l.netWeight} onChange={(e) => setLine(i, 'netWeight', e.target.value)} /></div>
                    <div><label className="label">Stone g (auto)</label>
                      <input className="input bg-paper-line/30" readOnly tabIndex={-1} value={stoneOf(l.grossWeight, l.netWeight)} /></div>
                    <div><label className="label">Cost per piece ₹</label>
                      <input className="input" inputMode="decimal" value={l.costPrice} onChange={(e) => setLine(i, 'costPrice', e.target.value)} /></div>
                    <div><label className="label">Quantity</label>
                      <input required className="input" inputMode="numeric" value={l.quantity} onChange={(e) => setLine(i, 'quantity', e.target.value.replace(/\D/g, ''))} /></div>
                  </div>
                </div>
              );
            })}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex gap-2">
                <button type="button" className="btn-ghost" onClick={() => setLines([...lines, blankLine()])}>Add another piece</button>
                <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save draft'}</button>
              </div>
              <div className="text-sm text-slate-600">Total cost: <span className="font-bold text-ink">{money(draftTotal)}</span></div>
            </div>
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
            <td className="p-3">{pieceCount(p)}</td>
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
