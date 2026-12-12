import { useEffect, useRef, useState } from 'react';
import api, { errMsg } from '../api';
import { useAuth } from '../context/AuthContext';
import { money, newKey } from '../status';
import { fmtDate } from '../format';
import { Notice } from '../components/Bits';
import InvoiceView from '../components/InvoiceView';
import FormatToggle from '../components/FormatToggle';
import { waLink } from '../whatsapp';

const MAROON = '#4a1424';
const GOLD = '#b8892f';
const card = 'rounded-xl border border-[#ece2d0] bg-white shadow-sm';
const input = 'w-full rounded-lg border border-[#e2d5bc] bg-white px-3 py-2 text-sm outline-none focus:border-[#b8892f] focus:ring-2 focus:ring-[#b8892f]/30';
const lab = 'mb-1 block text-[11px] font-semibold text-stone-500';
const btnGhost = 'rounded-lg border border-[#e2d5bc] bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-[#f6ead0] disabled:opacity-40';
const btnMain = 'rounded-lg px-4 py-2 text-sm font-bold text-white disabled:opacity-40';
const kbd = 'rounded border border-[#e2d5bc] bg-white px-1.5 py-0.5 text-[10px] font-bold text-stone-500';

// Payment modes: same keys the server already accepts.
const MODES = [['cash', 'Cash'], ['upi', 'UPI / QR'], ['card', 'POS Card'], ['bank', 'NEFT / RTGS']];
const r2 = (n) => Math.round(n * 100) / 100;
const timeNow = () => new Date().toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

// Customer ID formats: PAN = ABCDE1234F, GSTIN = 15 characters.
const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const GST_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const EMPTY_CUSTOMER = { name: '', phone: '', address: '', pan: '', gstin: '', dob: '' };
// Hallmark HUID is 6 letters / digits. It is optional; if typed it must be complete.
const HUID_RE = /^[A-Z0-9]{6}$/;

// WhatsApp always opens in the same named tab, so a second bill reuses the WhatsApp Web tab that is already open.
const WA_TAB = 'wa_tab';
const closeIfBlank = (w) => { try { if (w && w.location.href === 'about:blank') w.close(); } catch { /* existing WhatsApp tab: leave it open */ } };

const Trash = () => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /></svg>;

// Builds the WhatsApp link for a saved invoice and a customer.
const waFor = (cust, inv) => (cust?.phone ? waLink(cust.phone, {
  customerName: cust.name,
  number: inv?.number || inv?.invoiceNo || '',
  total: inv?.grandTotal ?? inv?.total ?? '',
  publicUrl: inv?.publicUrl || (inv?.publicToken ? `${window.location.origin}/bill/${inv.publicToken}` : undefined),
}) : null);

// Purity choices in the line editor (same as Register Product).
const PURITY_OPTS = {
  gold: [['24K', '24K'], ['22K', '22K'], ['20K', '20K'], ['18K', '18K'], ['14K', '14K']],
  silver: [['60', 'S 60'], ['70', 'S 70'], ['91', 'S 91'], ['925', 'S 92.5'], ['999', 'S 99.9']],
};
const purityChoices = (metal, current) => {
  const o = PURITY_OPTS[metal] || [];
  return !current || o.some(([v]) => v === current) ? o : [[current, current], ...o];
};

// Line editor helpers: only the values the user really changed are sent to the server.
const numOk = (v) => String(v ?? '').trim() !== '' && Number(v) >= 0;
const toNum = (v) => (v === undefined || v === null || String(v).trim() === '' ? undefined : Number(v));
const diffEd = (ed) => {
  const b = ed.base;
  const ch = {};
  for (const k of ['name', 'purity', 'netWeight', 'stoneWeight', 'stoneValue']) if (String(ed[k]).trim() !== String(b[k]).trim()) ch[k] = String(ed[k]).trim();
  if (ed.makingType !== b.makingType || String(ed.makingValue).trim() !== String(b.makingValue).trim()) { ch.makingType = ed.makingType; ch.makingValue = String(ed.makingValue).trim(); }
  return { ch, priceChanged: String(ed.price).trim() !== String(b.price).trim() };
};

function Tile({ label, value }) {
  return (
    <div className={`${card} px-4 py-3`}>
      <div className="text-[11px] font-semibold text-stone-500">{label}</div>
      <div className="text-lg font-extrabold" style={{ color: MAROON }}>{value}</div>
    </div>
  );
}

export default function Billing() {
  const { can, user } = useAuth();
  const scanRef = useRef(null);
  const wrapRef = useRef(null); // horizontal scroll wrapper of the items table
  const keyRef = useRef({ sig: '', key: '' }); // one key per distinct request, reused on retry
  const [codes, setCodes] = useState([]);
  const [billMode, setBillMode] = useState(null); // metal (gold/silver) or artificial
  const [includeArtificialGst, setIncludeArtificialGst] = useState(false);
  const billModeRef = useRef(null);
  const scannedModesRef = useRef(new Map());
  const pendingCodesRef = useRef(new Set());
  const [blockedItem, setBlockedItem] = useState(null);
  const [code, setCode] = useState('');
  const [discount, setDiscount] = useState('');
  const [discMode, setDiscMode] = useState('inr'); // inr | pct
  const [remark, setRemark] = useState(''); // free text printed on the bill (Narration)
  const [pos, setPos] = useState(''); // buyer's GST state code; empty = same state as the shop (CGST + SGST)
  const [overrides, setOverrides] = useState({}); // barcode -> { price, reason }
  const [edits, setEdits] = useState({});         // barcode -> { name, netWeight, stoneWeight, stoneValue, makingType, makingValue, reason }
  const [huids, setHuids] = useState({});         // barcode -> HUID typed by hand
  const [editing, setEditing] = useState(null);   // barcode whose line is being edited
  const [ed, setEd] = useState(null);             // editor form values + base (values when the editor was opened)
  const [autoOpen, setAutoOpen] = useState(null); // barcode just scanned: open its details editor as soon as the price arrives
  const [customer, setCustomer] = useState(null); // { _id, name, phone, address, pan, gstin, dob }
  const [cq, setCq] = useState('');
  const [found, setFound] = useState([]);
  const [newC, setNewC] = useState(null);
  const [quote, setQuote] = useState(null);
  const [quoteAt, setQuoteAt] = useState('');
  const [pays, setPays] = useState([{ mode: 'cash', amount: '' }]);
  const [msg, setMsg] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(null);
  const [format, setFormat] = useState('a4');

  const overrideList = Object.entries(overrides).map(([barcode, o]) => ({ barcode, price: Number(o.price), reason: o.reason }));
  const editList = Object.entries(edits).map(([barcode, e]) => ({
    barcode,
    name: e.name,
    purity: e.purity || undefined,
    netWeight: toNum(e.netWeight),
    stoneWeight: toNum(e.stoneWeight),
    stoneValue: toNum(e.stoneValue),
    makingType: e.makingType,
    makingValue: toNum(e.makingValue),
    reason: e.reason,
  }));
  const huidList = Object.entries(huids).filter(([c, h]) => h && codes.includes(c)).map(([barcode, huid]) => ({ barcode, huid }));
  const huidsOk = huidList.every((h) => HUID_RE.test(h.huid));

  // The discount sent to the server is always in rupees. In % mode it is worked out from the line totals.
  const linesTotal = quote?.lines?.reduce((s, l) => s + Number(l.price.total || 0), 0) || 0;
  const effDiscount = discMode === 'pct' ? r2((linesTotal * (Number(discount) || 0)) / 100) : Number(discount) || 0;

  // Show the price whenever the tags, discount, line edits or a manager's price change moves.
  useEffect(() => {
    if (!codes.length) { setQuote(null); return; }
    let live = true;
    api.post('/invoices/preview', { barcodes: codes, discount: effDiscount, overrides: overrideList, lineEdits: editList, placeOfSupply: pos || undefined, includeArtificialGst })
      .then((r) => { if (live) { setQuote(r.data); setQuoteAt(timeNow()); setMsg(null); } })
      .catch((e) => { if (live) { setQuote(null); setMsg({ type: 'err', text: errMsg(e) }); } });
    return () => { live = false; };
  }, [codes, effDiscount, overrides, edits, pos, includeArtificialGst]); // eslint-disable-line

  useEffect(() => { if (quote && pays.length === 1) setPays([{ ...pays[0], amount: String(quote.grandTotal) }]); }, [quote?.grandTotal]); // eslint-disable-line
  useEffect(() => { setConfirming(false); }, [codes, discount, discMode, overrides, edits, huids, pays, customer, includeArtificialGst]);

  // When a line editor opens or closes, bring the table back to the left edge so the Item column is never cut off.
  useEffect(() => { if (wrapRef.current) wrapRef.current.scrollLeft = 0; }, [editing]);

  useEffect(() => {
    if (!can('customers.read') || cq.trim().length < 2) { setFound([]); return; }
    const t = setTimeout(() => api.get('/customers', { params: { q: cq.trim() } }).then((r) => setFound(r.data.slice(0, 5))).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [cq]); // eslint-disable-line

  const scan = async (e) => {
    e.preventDefault();
    const c = code.trim();
    if (!c) return;
    setCode('');
    if (codes.includes(c) || scannedModesRef.current.has(c) || pendingCodesRef.current.has(c)) return setMsg({ type: 'err', text: `${c} is already on this bill` });
    pendingCodesRef.current.add(c);
    try {
      const { data } = await api.get(`/items/scan/${encodeURIComponent(c)}`);
      const incomingMode = data.item?.metal === 'artificial' || /^ART-/i.test(String(data.item?.sku || '')) ? 'artificial' : 'metal';
      const existingMode = billModeRef.current;
      if (existingMode && existingMode !== incomingMode) {
        setMsg(null);
        setBlockedItem({ existingMode, incomingMode, barcode: c });
        return;
      }
      if (!existingMode) {
        billModeRef.current = incomingMode;
        setBillMode(incomingMode);
      }
      scannedModesRef.current.set(c, incomingMode);
      setCodes((current) => (current.includes(c) ? current : [...current, c]));
      setMsg(null);
      if (can('price.override') && incomingMode !== 'artificial') setAutoOpen(c);
    }
    catch (x) { setMsg({ type: 'err', text: errMsg(x) }); }
    finally { pendingCodesRef.current.delete(c); }
    scanRef.current?.focus();
  };

  const addCustomer = async (e) => {
    e.preventDefault();
    const address = newC.address.trim();
    const dob = newC.dob.trim();
    const phone = newC.phone.trim().replace(/[\s-]/g, '');
    if (!/^\+?\d{10,15}$/.test(phone)) return setMsg({ type: 'err', text: 'Enter a phone number of 10 to 15 digits.' });
    if (!address) return setMsg({ type: 'err', text: 'Customer address is required.' });
    if (!dob) return setMsg({ type: 'err', text: 'Customer date of birth is required.' });
    const pan = newC.pan.trim().toUpperCase();
    const gstin = newC.gstin.trim().toUpperCase();
    if (pan && !PAN_RE.test(pan)) return setMsg({ type: 'err', text: 'PAN is not valid. Format: ABCDE1234F' });
    if (gstin && !GST_RE.test(gstin)) return setMsg({ type: 'err', text: 'GST number is not valid. It must be 15 characters.' });
    const body = { name: newC.name.trim(), phone, address, dob };
    if (pan) body.pan = pan;
    if (gstin) body.gstin = gstin;
    try { const { data } = await api.post('/customers', body); setCustomer(data); setNewC(null); setMsg(null); }
    catch (x) {
      if (x.response?.data?.customer) {
        const existing = x.response.data.customer;
        try {
          const missing = {};
          for (const [field, value] of Object.entries({ address, dob, pan, gstin })) {
            if (!existing[field] && value) missing[field] = value;
          }
          const saved = Object.keys(missing).length
            ? (await api.patch(`/customers/${existing._id}`, missing)).data
            : existing;
          setCustomer(saved); setNewC(null); setMsg(null);
        } catch (updateError) { setMsg({ type: 'err', text: errMsg(updateError) }); }
      } else setMsg({ type: 'err', text: errMsg(x) });
    }
  };

  const total = quote?.grandTotal ?? 0;
  const paid = pays.reduce((t, p) => t + (Number(p.amount) || 0), 0);
  const left = r2(total - paid);
  const valid = quote && left === 0 && pays.every((p) => Number(p.amount) > 0) && huidsOk && !saving;

  // Figures for the summary tiles and breakdown, all worked out from the server's quote.
  const lines = quote?.lines || [];
  const artificialBill = billMode === 'artificial';
  const sum = (f) => lines.reduce((s, l) => s + Number(f(l) || 0), 0);
  const metalTotal = sum((l) => l.price.metalValue);
  const makingTotal = sum((l) => Number(l.price.making || 0) + Number(l.price.wastage || 0));
  const taxable = quote ? r2(Number(quote.subtotal) - Number(quote.discount || 0)) : 0;
  const tax = quote ? Number(quote.cgst || 0) + Number(quote.sgst || 0) + Number(quote.igst || 0) : 0;
  const roundOff = quote ? r2(total - (taxable + tax)) : 0;

  // ---- line editor ----
  const openEditor = (c, l) => {
    const stoneW = Math.max(Number(l?.grossWeight) - Number(l?.netWeight), 0);
    const base = {
      name: l?.name || '',
      metal: l?.metal || '',
      artificial: l?.metal === 'artificial' || billMode === 'artificial',
      purity: l?.purity || '',
      netWeight: String(l?.netWeight ?? ''),
      stoneWeight: String(r2(stoneW * 1000) / 1000),
      stoneValue: String(l?.price?.stones ?? 0),
      makingType: 'fixed',
      makingValue: String(r2(Number(l?.price?.making || 0) + Number(l?.price?.wastage || 0))),
      price: String(l?.price?.subtotal ?? ''),
    };
    setEd({ ...base, reason: '', base });
    setEditing(c);
    if (wrapRef.current) wrapRef.current.scrollLeft = 0;
  };
  const applyEditor = (c) => {
    const { ch, priceChanged } = diffEd(ed);
    if (Object.keys(ch).length) setEdits({ ...edits, [c]: { ...(edits[c] || {}), ...ch, reason: ed.reason.trim() } });
    if (priceChanged) setOverrides({ ...overrides, [c]: { price: ed.price, reason: ed.reason.trim() } });
    setEditing(null);
  };
  const undoLine = (c) => {
    const e = { ...edits }; delete e[c]; setEdits(e);
    const o = { ...overrides }; delete o[c]; setOverrides(o);
  };
  const dropCode = (c) => {
    const remaining = codes.filter((x) => x !== c);
    setCodes(remaining);
    scannedModesRef.current.delete(c);
    const nextMode = remaining.length ? scannedModesRef.current.get(remaining[0]) || null : null;
    billModeRef.current = nextMode;
    setBillMode(nextMode);
    if (!nextMode) setIncludeArtificialGst(false);
    undoLine(c);
    const h = { ...huids }; delete h[c]; setHuids(h);
    if (editing === c) setEditing(null);
    if (autoOpen === c) setAutoOpen(null);
  };

  // Scan -> details editor opens by itself as soon as the server's price for that piece is ready.
  useEffect(() => {
    if (!autoOpen) return;
    const l = lines.find((x) => x.barcode === autoOpen);
    if (l) { openEditor(autoOpen, l); setAutoOpen(null); }
  }, [autoOpen, quote]); // eslint-disable-line

  const save = async () => {
    const body = {
      barcodes: codes, discount: effDiscount, overrides: overrideList, lineEdits: editList, huids: huidList,
      placeOfSupply: pos || undefined, customerId: customer?._id, remark: remark.trim() || undefined, includeArtificialGst,
      payments: pays.map((p) => ({ mode: p.mode, amount: Number(p.amount) })),
    };
    const sig = JSON.stringify(body);
    if (keyRef.current.sig !== sig) keyRef.current = { sig, key: newKey() };

    // Grab the WhatsApp tab right now, inside the click, so the browser does not block it.
    const wa = customer?.phone ? window.open('', WA_TAB) : null;

    setSaving(true); setMsg(null);
    try {
      const { data } = await api.post('/invoices', body, { headers: { 'Idempotency-Key': keyRef.current.key } });
      setDone(data); // "Paid" is only ever shown after the server confirms the save
      const link = waFor(customer, data);
      if (wa) {
        if (link) { wa.location.href = link; wa.focus(); } else closeIfBlank(wa);
      }
    } catch (x) {
      closeIfBlank(wa);
      setConfirming(false);
      setMsg({ type: 'err', text: x.response ? `Bill not saved. ${errMsg(x)}. Nothing was recorded and the pieces are still unsold.` : "We couldn't confirm whether the bill was saved. Press Save again. It will not create a second bill." });
    } finally { setSaving(false); }
  };

  // Manual resend from the "Paid" screen, in case the tab was blocked or closed.
  const sendWhatsApp = () => {
    const link = waFor(customer, done);
    if (!link) return;
    const w = window.open(link, WA_TAB);
    w?.focus();
  };

  const clearTray = () => {
    setCodes([]);
    scannedModesRef.current.clear();
    billModeRef.current = null;
    setBillMode(null);
    setIncludeArtificialGst(false);
    setOverrides({}); setEdits({}); setHuids({}); setEditing(null); setAutoOpen(null);
  };

  const reset = () => { setRemark(''); setCodes([]); scannedModesRef.current.clear(); billModeRef.current = null; setBillMode(null); setIncludeArtificialGst(false); setBlockedItem(null); setDiscount(''); setDiscMode('inr'); setPos(''); setOverrides({}); setEdits({}); setHuids({}); setEditing(null); setAutoOpen(null); setCustomer(null); setPays([{ mode: 'cash', amount: '' }]); setDone(null); setMsg(null); setConfirming(false); keyRef.current = { sig: '', key: '' }; };
  const setPay = (i, patch) => setPays(pays.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  // Keyboard friendly: F2 = scan field, F9 = review and save, Esc = back out of the confirmation.
  useEffect(() => {
    const h = (e) => {
      if (e.key === 'F2') { e.preventDefault(); scanRef.current?.focus(); }
      else if (e.key === 'F9' && valid && !confirming) { e.preventDefault(); setConfirming(true); }
      else if (e.key === 'Escape') { setConfirming(false); setBlockedItem(null); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });

  if (done) {
    return (
      <div className="space-y-4 bg-[#fbf6ee] p-4 md:p-6">
        <div className={`${card} flex flex-wrap items-center gap-3 p-4 print:hidden`}>
          <span className="rounded-full bg-emerald-100 px-3 py-1 text-sm font-bold text-emerald-800">Paid</span>
          <FormatToggle value={format} onChange={setFormat} />
          <button className={btnMain} style={{ background: MAROON }} onClick={() => window.print()}>Print invoice</button>
          {customer?.phone && <button className={btnMain} style={{ background: '#1f9d55' }} onClick={sendWhatsApp}>Send on WhatsApp</button>}
          <button className={btnGhost} onClick={reset}>New bill</button>
        </div>
        <InvoiceView invoice={done} format={format} />
      </div>
    );
  }

  return (
    <div className="grid gap-5 bg-[#fbf6ee] p-4 md:p-6 lg:grid-cols-[minmax(0,1fr)_23rem]">
      {/* ───────── Left column ───────── */}
      <div className="min-w-0 space-y-4">
        <div className={`${card} flex flex-wrap items-center justify-between gap-3 p-4`}>
          <div>
            <h1 className="text-xl font-extrabold" style={{ color: MAROON }}>Active Register{user?.name ? `: ${user.name}` : ''}</h1>
            <p className="text-xs font-semibold text-[#7a5a12]">{quote ? `Rates applied @ ${quoteAt}` : 'Rates are applied when the first piece is added'}</p>
          </div>
          <div className="flex flex-wrap gap-2 text-xs text-stone-500">
            {billMode && <span className="rounded-full bg-[#f6ead0] px-2.5 py-1 font-bold text-[#7a5a12]">{billMode === 'artificial' ? 'Artificial bill' : 'Gold / Silver bill'}</span>}
            <span><span className={kbd}>F2</span> Focus scanner</span>
            <span><span className={kbd}>F9</span> Pay & print</span>
            <span><span className={kbd}>Esc</span> Back</span>
          </div>
        </div>

        <form onSubmit={scan} className="flex gap-2">
          <label htmlFor="scan" className="sr-only">Scan tag</label>
          <input id="scan" ref={scanRef} autoFocus className={`${input} !rounded-xl !py-3 text-base`} placeholder="Scan HUID / RFID, or type the barcode and press Enter" value={code} onChange={(e) => setCode(e.target.value)} />
          <button className={`${btnMain} !rounded-xl px-6`} style={{ background: MAROON }}>Add Piece</button>
        </form>
        <Notice msg={msg} />

        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Tile label="Total pieces" value={`${codes.length} item${codes.length === 1 ? '' : 's'}`} />
          <Tile label="Gross weight" value={`${sum((l) => l.grossWeight).toFixed(3)} g`} />
          <Tile label="Net gold weight" value={`${sum((l) => l.netWeight).toFixed(3)} g`} />
          <Tile label="Making & wastage" value={money(makingTotal)} />
        </div>

        <div className={`${card} overflow-hidden`}>
          <div className="flex flex-wrap items-center gap-3 border-b border-[#f0e6d4] p-4">
            <h2 className="font-extrabold" style={{ color: MAROON }}>Billed Ornaments & Articles</h2>
            <span className="rounded-full bg-[#f6ead0] px-3 py-0.5 text-xs font-bold text-[#7a5a12]">{codes.length} piece{codes.length === 1 ? '' : 's'} in tray</span>
            {codes.length > 0 && <button className={`${btnGhost} ml-auto`} onClick={clearTray}>Clear Tray</button>}
          </div>

          {!codes.length ? (
            <div className="p-8 text-center text-sm text-stone-500">No pieces yet. Scan the first tag to start the bill.</div>
          ) : (
            <div ref={wrapRef} className="overflow-x-auto">
              <table className={`w-full ${artificialBill ? 'min-w-[500px]' : 'min-w-[760px]'} text-left text-sm`}>
                <thead><tr className="border-b border-[#ece2d0] text-[11px] text-stone-500">
                  {['Item', 'HUID', ...(artificialBill ? [] : ['Stone / Enamel', 'Net wt (g)', 'Rate & making']), artificialBill && includeArtificialGst ? 'Total incl. GST (₹)' : 'Total taxable (₹)', 'Action'].map((h) => <th key={h} className="p-3 font-semibold">{h}</th>)}
                </tr></thead>
                <tbody>
                  {codes.map((c) => {
                    const l = lines.find((x) => x.barcode === c);
                    const touched = !!(edits[c] || overrides[c]);
                    const h = huids[c] || '';
                    const st = editing === c && ed ? diffEd(ed) : null;
                    const editorArtificial = ed?.artificial || ed?.metal === 'artificial';
                    const fieldsOk = ed && !editorArtificial && ed.name.trim() && ['netWeight', 'stoneWeight', 'stoneValue', 'makingValue', 'price'].every((k) => numOk(ed[k]));
                    const canApply = st && fieldsOk && (Object.keys(st.ch).length > 0 || st.priceChanged) && ed.reason.trim();
                    return (
                      <FragmentRow key={c}>
                        <tr className="border-b border-[#f3ebdc] align-top">
                          <td className="p-3"><div className="font-bold" style={{ color: MAROON }}>{l?.name || c}{touched && <span className="ml-2 rounded bg-[#f6ead0] px-1.5 py-0.5 text-[10px] font-bold text-[#7a5a12]">Edited</span>}</div><div className="text-xs text-stone-500">{c}{l && ` · ${l.metal} ${l.purity}`}</div>
                            {l?.price.overridden && <div className="mt-1 text-[11px] font-semibold text-[#7a5a12]">Price changed from {money(l.price.originalSubtotal)} to {money(l.price.subtotal)}: {l.price.overrideReason}</div>}</td>
                          <td className="p-3">
                            <input aria-label={`HUID for ${c}`} className={`${input} !w-28 font-mono uppercase tracking-wider`} maxLength={6} placeholder="HUID" value={h}
                              onChange={(e) => setHuids({ ...huids, [c]: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })} />
                            {h && !HUID_RE.test(h) && <div className="mt-1 text-[10px] font-semibold text-red-700">6 characters</div>}
                          </td>
                          {!artificialBill && <td className="p-3">{l ? <><div className="font-semibold">{Math.max(Number(l.grossWeight) - Number(l.netWeight), 0).toFixed(3)} g</div><div className="text-xs text-stone-500">Stones {money(l.price.stones)}</div></> : '…'}</td>}
                          {!artificialBill && <td className="p-3">{l ? <><div className="font-bold">{Number(l.netWeight).toFixed(3)} g</div><div className="text-xs text-[#7a5a12]">Metal: {money(l.price.metalValue)}</div></> : '…'}</td>}
                          {!artificialBill && <td className="p-3">{l ? <><div className="font-bold">{money(Number(l.price.making || 0) + Number(l.price.wastage || 0))}</div><div className="text-xs text-stone-500">{l.ratePerGram ? `@ ${money(l.ratePerGram)}/g` : 'Fixed price'}{l.price.fixedPrice > 0 && ` + fixed ${money(l.price.fixedPrice)}`}</div></> : '…'}</td>}
                          <td className="p-3 text-base font-extrabold" style={{ color: MAROON }}>{l ? money(l.price.total) : '…'}</td>
                          <td className="p-3"><div className="flex items-center gap-3 text-stone-500">
                            {can('price.override') && touched && <button className="text-xs font-semibold underline" onClick={() => undoLine(c)}>Undo edits</button>}
                            <button aria-label="Remove piece" title="Remove" className="hover:text-red-700" onClick={() => dropCode(c)}><Trash /></button>
                          </div></td>
                        </tr>
                        {editing === c && ed && !editorArtificial && (
                          <tr className="border-b border-[#f3ebdc] bg-[#fbf1d8]/60"><td colSpan={7} className="p-0">
                            {/* Sticky wrapper: the editor stays inside the visible width even if the table is wider than its container. */}
                            <div className="sticky left-0 p-3" style={{ width: wrapRef.current?.clientWidth || undefined }}>
                              <div className="grid gap-3 md:grid-cols-4">
                                {!editorArtificial && <div className="md:col-span-2"><label className={lab} htmlFor="e-name">Item name</label><input id="e-name" autoFocus className={input} value={ed.name} onChange={(e) => setEd({ ...ed, name: e.target.value })} /></div>}
                                {ed.metal !== 'artificial' && (PURITY_OPTS[ed.metal] || ed.purity) && (
                                  <div><label className={lab} htmlFor="e-pu">Purity</label>
                                    <select id="e-pu" className={input} value={ed.purity} onChange={(e) => setEd({ ...ed, purity: e.target.value })}>
                                      {purityChoices(ed.metal, ed.base.purity).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                                    </select></div>
                                )}
                                {!editorArtificial && <div><label className={lab} htmlFor="e-net">Net weight (g)</label><input id="e-net" className={input} inputMode="decimal" value={ed.netWeight} onChange={(e) => setEd({ ...ed, netWeight: e.target.value })} /></div>}
                                {!editorArtificial && <div><label className={lab} htmlFor="e-sw">Stone weight (g)</label><input id="e-sw" className={input} inputMode="decimal" value={ed.stoneWeight} onChange={(e) => setEd({ ...ed, stoneWeight: e.target.value })} /></div>}
                                {!editorArtificial && <div><label className={lab} htmlFor="e-sv">Stone value (₹)</label><input id="e-sv" className={input} inputMode="decimal" value={ed.stoneValue} onChange={(e) => setEd({ ...ed, stoneValue: e.target.value })} /></div>}
                                {!editorArtificial && <div><label className={lab} htmlFor="e-mk">Making charge</label>
                                  <div className="flex gap-1">
                                    <select aria-label="Making type" className={`${input} !w-28`} value={ed.makingType} onChange={(e) => setEd({ ...ed, makingType: e.target.value })}><option value="fixed">fixed ₹</option><option value="percent">percent</option><option value="per_gram">per gram</option></select>
                                    <input id="e-mk" className={input} inputMode="decimal" value={ed.makingValue} onChange={(e) => setEd({ ...ed, makingValue: e.target.value })} />
                                  </div></div>}
                                {!editorArtificial && <div><label className={lab} htmlFor="e-pr">Price before tax (₹)</label><input id="e-pr" className={input} inputMode="decimal" value={ed.price} onChange={(e) => setEd({ ...ed, price: e.target.value })} /></div>}
                                <div className="md:col-span-2"><label className={lab} htmlFor="e-rs">Reason (kept in the audit log)</label><input id="e-rs" className={input} value={ed.reason} onChange={(e) => setEd({ ...ed, reason: e.target.value })} /></div>
                              </div>
                              {!editorArtificial && <p className="mt-2 text-[11px] text-stone-500">Only the values you change are applied. If you change the weight or making, the price is worked out again. A price typed in "Price before tax" replaces the worked-out price.</p>}
                              <div className="mt-3 flex gap-2">
                                <button className={btnMain} style={{ background: MAROON }} disabled={!canApply} onClick={() => applyEditor(c)}>Apply</button>
                                <button className={btnGhost} onClick={() => setEditing(null)}>Cancel</button>
                              </div>
                            </div>
                          </td></tr>
                        )}
                      </FragmentRow>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className={`${card} space-y-2 p-4`}>
          <label className="font-extrabold" style={{ color: MAROON }} htmlFor="remark">Remark <span className="text-xs font-normal text-stone-500">(optional, prints on the bill)</span></label>
          <textarea id="remark" rows={2} maxLength={300} className={input} placeholder="e.g. Size to be adjusted, deliver on Monday" value={remark} onChange={(e) => setRemark(e.target.value)} />
          <div className="text-right text-[10px] text-stone-400">{remark.length}/300</div>
        </div>
      </div>

      {/* ───────── Right column ───────── */}
      <aside className="min-w-0 space-y-4">
        {can('customers.read') && (
          <div className={`${card} space-y-3 p-4`}>
            <h2 className="font-extrabold" style={{ color: MAROON }}>Customer Details</h2>
            {customer ? (
              <div className="flex items-center gap-3 rounded-lg bg-[#faf4e8] p-3">
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-sm font-extrabold text-white" style={{ background: GOLD }}>{(customer.name || '?').split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase()}</div>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-bold" style={{ color: MAROON }}>{customer.name}</div>
                  <div className="text-xs text-stone-500">Phone: {customer.phone || 'N/A'}</div>
                  <div className="text-[11px] text-stone-500">Address: {customer.address || 'N/A'}</div>
                  <div className="text-[11px] text-stone-500">Date of birth: {customer.dob ? fmtDate(customer.dob, 'UTC') : 'N/A'}</div>
                  <div className="text-[11px] text-stone-500">GST: {customer.gstin || 'N/A'}</div>
                  <div className="text-[11px] text-stone-500">PAN: {customer.pan || 'N/A'}</div>
                </div>
                <button className="text-xs font-semibold text-red-700 underline" onClick={() => setCustomer(null)}>Remove</button>
              </div>
            ) : newC ? (
              <form onSubmit={addCustomer} className="space-y-2">
                <input aria-label="Customer name" className={input} placeholder="Name" required value={newC.name} onChange={(e) => setNewC({ ...newC, name: e.target.value })} />
                <input aria-label="Customer phone" className={input} placeholder="Phone" inputMode="tel" required value={newC.phone} onChange={(e) => setNewC({ ...newC, phone: e.target.value })} />
                <textarea aria-label="Customer address" required className={input} rows={2} placeholder="Address" value={newC.address} onChange={(e) => setNewC({ ...newC, address: e.target.value })} />
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className={lab} htmlFor="pan">PAN</label>
                    <input id="pan" className={`${input} uppercase`} placeholder="ABCDE1234F" maxLength={10} value={newC.pan} onChange={(e) => setNewC({ ...newC, pan: e.target.value.toUpperCase() })} />
                  </div>
                  <div>
                    <label className={lab} htmlFor="dob">Date of birth</label>
                    <input id="dob" type="date" required className={input} max={new Date().toISOString().slice(0, 10)} value={newC.dob} onChange={(e) => setNewC({ ...newC, dob: e.target.value })} />
                  </div>
                </div>
                <div>
                  <label className={lab} htmlFor="gstin">GST number (optional)</label>
                  <input id="gstin" className={`${input} uppercase`} placeholder="15-character GSTIN" maxLength={15} value={newC.gstin} onChange={(e) => setNewC({ ...newC, gstin: e.target.value.toUpperCase() })} />
                </div>
                <div className="flex gap-2"><button className={btnMain} style={{ background: MAROON }}>Save customer</button><button type="button" className={btnGhost} onClick={() => setNewC(null)}>Cancel</button></div>
              </form>
            ) : (
              <>
                <input aria-label="Find customer" className={input} placeholder="Find by name or phone" value={cq} onChange={(e) => setCq(e.target.value)} />
                {found.map((c) => <button key={c._id} className="block w-full rounded-lg border border-[#f0e6d4] p-2 text-left text-sm hover:bg-[#faf4e8]" onClick={() => { setCustomer(c); setCq(''); setFound([]); }}>{c.name} · {c.phone}</button>)}
                <div className="flex items-center justify-between text-xs">
                  <label className="flex items-center gap-2 text-stone-600"><input type="checkbox" checked readOnly /> Walk-in (anonymous)</label>
                  {can('customers.write') && <button className="font-semibold underline" style={{ color: MAROON }} onClick={() => setNewC({ ...EMPTY_CUSTOMER, phone: cq.replace(/\D/g, '') })}>+ New customer</button>}
                </div>
              </>
            )}
          </div>
        )}

        {artificialBill && (
          <label className={`${card} flex cursor-pointer items-start gap-3 p-4 text-sm`}>
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#4a1424]" checked={includeArtificialGst} onChange={(e) => setIncludeArtificialGst(e.target.checked)} />
            <span><span className="block font-extrabold" style={{ color: MAROON }}>Include GST</span><span className="mt-0.5 block text-xs text-stone-500">Applies the shop GST rate set in Shop Setup to the selling price.</span></span>
          </label>
        )}

        <div className={`${card} space-y-2 p-4 text-sm`}>
          <div className="flex items-center justify-between"><h2 className="font-extrabold" style={{ color: MAROON }}>Billing Breakdown</h2><span className="text-[11px] text-stone-500">State code: {pos || 'shop state'}</span></div>
          <div className="flex justify-between"><span className="text-stone-600">Gross metal value</span><b>{money(metalTotal)}</b></div>
          <div className="flex justify-between"><span className="text-stone-600">Making & wastage charges</span><b>{money(makingTotal)}</b></div>
          <div className="flex justify-between"><span className="text-stone-600">Value</span><b>{money(quote?.subtotal)}</b></div>

          {can('billing.discount') && (
            <div className="rounded-lg bg-[#fbf1d8] p-3">
              <div className="mb-1 flex items-center justify-between text-xs font-semibold text-[#7a5a12]"><label htmlFor="ds">Discount</label>{quote?.discount > 0 && <span>− {money(quote.discount)}</span>}</div>
              <div className="flex items-stretch gap-2">
                <input id="ds" className={`${input} min-w-0 flex-1`} inputMode="decimal" placeholder={discMode === 'pct' ? '0 %' : '0 ₹'} value={discount} onChange={(e) => setDiscount(e.target.value)} />
                <div className="flex shrink-0 gap-1 rounded-lg border border-[#e2d5bc] bg-white p-1" role="radiogroup" aria-label="Discount type">
                  {[['inr', '₹'], ['pct', '%']].map(([k, l]) => (
                    <button key={k} type="button" role="radio" aria-checked={discMode === k} onClick={() => setDiscMode(k)}
                      className={`grid w-9 place-items-center rounded-md text-sm font-bold transition ${discMode === k ? 'text-white shadow-sm' : 'text-stone-500 hover:bg-[#faf4e8]'}`}
                      style={discMode === k ? { background: MAROON } : {}}>{l}</button>
                  ))}
                </div>
              </div>
              <label className={`${lab} mt-2`} htmlFor="pos">Place of supply (state code, optional)</label>
              <input id="pos" className={input} inputMode="numeric" maxLength={2} placeholder="e.g. 27" value={pos} onChange={(e) => setPos(e.target.value.replace(/\D/g, ''))} />
            </div>
          )}

          <div className="flex justify-between border-t border-[#f0e6d4] pt-2"><span className="font-semibold">Taxable amount</span><b>{money(taxable)}</b></div>
          {quote?.gst > 0 && (quote.igst > 0
            ? <div className="flex justify-between"><span className="text-stone-600">IGST</span><b>{money(quote.igst)}</b></div>
            : <>
                <div className="flex justify-between"><span className="text-stone-600">CGST</span><b>{money(quote?.cgst)}</b></div>
                <div className="flex justify-between"><span className="text-stone-600">SGST</span><b>{money(quote?.sgst)}</b></div>
              </>)}
          {quote && roundOff !== 0 && <div className="flex justify-between text-stone-500"><span>Round off</span><span>{roundOff > 0 ? '+' : '−'}{money(Math.abs(roundOff))}</span></div>}

          <div className="mt-2 rounded-xl p-4 text-white" style={{ background: `linear-gradient(120deg, ${MAROON}, #6b2236)` }}>
            <div className="text-[11px] font-semibold opacity-80">Total net payable</div>
            <div className="text-3xl font-extrabold">{money(total)}</div>
          </div>
        </div>

        <div className={`${card} space-y-3 p-4`}>
          <div className="flex items-center justify-between"><h2 className="font-extrabold" style={{ color: MAROON }}>Payment Tender</h2>
            <button className="text-xs font-semibold underline" style={{ color: GOLD }} onClick={() => setPays([...pays, { mode: 'upi', amount: left > 0 ? String(left) : '' }])}>Split tender</button></div>
          {pays.map((p, i) => {
            const others = pays.reduce((t, x, j) => (j === i ? t : t + (Number(x.amount) || 0)), 0);
            return (
              <div key={i} className="space-y-2">
                <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label="Payment mode">
                  {MODES.map(([k, l]) => (
                    <button key={k} type="button" role="radio" aria-checked={p.mode === k} onClick={() => setPay(i, { mode: k })}
                      className={`rounded-lg border px-1 py-2.5 text-center text-[11px] font-bold ${p.mode === k ? 'text-white' : 'border-[#e2d5bc] bg-white text-stone-600 hover:bg-[#faf4e8]'}`} style={p.mode === k ? { background: MAROON, borderColor: MAROON } : {}}>{l}</button>
                  ))}
                </div>
                <div className="flex items-stretch gap-2">
                  <input aria-label="Amount" className={`${input} min-w-0 flex-1 text-lg font-extrabold`} inputMode="decimal" value={p.amount} onChange={(e) => setPay(i, { amount: e.target.value })} />
                  <button type="button" className={`${btnGhost} shrink-0 whitespace-nowrap`} disabled={!quote} onClick={() => setPay(i, { amount: String(Math.max(r2(total - others), 0)) })}>Exact ₹</button>
                  {pays.length > 1 && <button type="button" className="shrink-0 whitespace-nowrap text-xs font-semibold text-red-700" onClick={() => setPays(pays.filter((_, j) => j !== i))}>Remove</button>}
                </div>
              </div>
            );
          })}
          {quote && left !== 0 && <div className="text-sm font-semibold text-red-700">{left > 0 ? `${money(left)} still to pay` : `${money(-left)} too much`}</div>}
        </div>

        {/* Checkout stays disabled until everything is valid, then asks for one confirmation. */}
        {!confirming ? (
          <button className="w-full rounded-xl py-4 text-base font-extrabold text-white disabled:opacity-40" style={{ background: `linear-gradient(120deg, ${MAROON}, #6b2236)` }} disabled={!valid} onClick={() => setConfirming(true)}>
            Review & Generate Invoice <span className="ml-2 rounded bg-white/20 px-1.5 text-xs">F9</span>
          </button>
        ) : (
          <div className="space-y-2 rounded-xl border border-[#b8892f] bg-[#fbf1d8] p-4 text-sm">
            <div className="font-bold" style={{ color: MAROON }}>Save this bill?</div>
            <div>{codes.length} piece{codes.length > 1 ? 's' : ''}, total {money(total)}{customer ? `, for ${customer.name}` : ''}. Paid: {pays.map((p) => `${p.mode} ${money(p.amount)}`).join(', ')}.</div>
            {customer?.phone && <div className="text-xs font-semibold text-emerald-800">After saving, WhatsApp will open for {customer.phone}.</div>}
            <div className="flex gap-2"><button className={`${btnMain} flex-1`} style={{ background: MAROON }} disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Confirm and save'}</button><button className={btnGhost} disabled={saving} onClick={() => setConfirming(false)}>Back</button></div>
          </div>
        )}
        <button className={`${btnGhost} w-full !py-2.5 !text-red-700`} onClick={reset}>Cancel bill</button>
      </aside>

      {blockedItem && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-sm"
          onMouseDown={(event) => { if (event.target === event.currentTarget) { setBlockedItem(null); scanRef.current?.focus(); } }}
        >
          <section role="dialog" aria-modal="true" aria-labelledby="mixed-bill-title" className="w-full max-w-md overflow-hidden rounded-2xl border border-white/80 bg-white shadow-2xl">
            <div className="border-b border-paper-line bg-gradient-to-br from-gold-soft/70 via-white to-paper/80 p-5">
              <div className="mb-2 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-ruby-soft text-ruby" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M12 7.5v5m0 3.5h.01" /></svg>
              </div>
              <h2 id="mixed-bill-title" className="text-lg font-extrabold text-ink">This item cannot be added</h2>
            </div>
            <div className="space-y-4 p-5">
              <p className="text-sm leading-6 text-slate-600">
                {blockedItem.existingMode === 'artificial'
                  ? 'This bill contains artificial jewellery. Gold or silver items cannot be added to it. Please create a separate bill for gold or silver jewellery.'
                  : 'This bill contains gold or silver items. Artificial jewellery cannot be added to it. Please create a separate bill for artificial jewellery.'}
              </p>
              <p className="rounded-lg bg-paper px-3 py-2 text-xs font-semibold text-slate-500">Barcode: {blockedItem.barcode}</p>
              <div className="flex justify-end">
                <button type="button" autoFocus className="btn-primary !rounded-lg" onClick={() => { setBlockedItem(null); scanRef.current?.focus(); }}>Got it</button>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

// A table row pair (row + optional editor row) needs a keyed wrapper.
function FragmentRow({ children }) { return <>{children}</>; }
