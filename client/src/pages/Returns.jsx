import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { errMsg } from '../api';
import { useAuth } from '../context/AuthContext';
import { money } from '../status';
import { Notice, Table } from '../components/Bits';

const PAY_MODES = [['cash', 'Cash'], ['upi', 'UPI'], ['card', 'Card'], ['bank', 'Bank transfer']];
const modeLabel = (m) => (PAY_MODES.find(([k]) => k === m) || [m, m || ''])[1];

// What happened, in one line, for the list.
function typeText(r) {
  if (r.settlement === 'exchange') {
    const e = r.exchange || {};
    if (r.status !== 'completed') return `Exchange for ${(e.barcodes || []).join(', ')}`;
    const tail = e.extraPaid > 0 ? `, customer paid ${money(e.extraPaid)} (${modeLabel(e.payMode)})`
      : e.refundBack > 0 ? `, paid back ${money(e.refundBack)} (${modeLabel(e.payMode)})` : '';
    return <>Exchange → <Link className="font-semibold underline" to={`/invoices/no/${e.invoiceNo}`}>{e.invoiceNo}</Link>{tail}</>;
  }
  if (r.settlement === 'credit_note') return `Credit note ${r.creditNoteNo || ''}`;
  return `Return, refund by ${modeLabel(r.refundMode)}`;
}

export default function Returns() {
  const { can } = useAuth();
  const [no, setNo] = useState('');
  const [inv, setInv] = useState(null);
  const [taken, setTaken] = useState(new Set()); // pieces of this bill already returned or waiting
  const [pick, setPick] = useState({}); // barcode -> refund value string (present = selected)
  const [reason, setReason] = useState('');
  const [settlement, setSettlement] = useState('refund'); // refund = Return, exchange = Exchange
  const [refundMode, setRefundMode] = useState('cash');
  const [newCode, setNewCode] = useState('');
  const [newCodes, setNewCodes] = useState([]);
  const [newQuote, setNewQuote] = useState(null); // price of the new pieces
  const [payMode, setPayMode] = useState('cash');
  const [busy, setBusy] = useState(false);
  const [list, setList] = useState([]);
  const [msg, setMsg] = useState(null);

  const load = () => api.get('/returns').then((r) => setList(r.data)).catch((e) => setMsg({ type: 'err', text: errMsg(e) }));
  useEffect(() => { load(); }, []);

  const credit = Object.values(pick).reduce((t, v) => t + (Number(v) || 0), 0);
  const newTotal = newQuote?.grandTotal || 0;
  const diff = Math.round((newTotal - credit) * 100) / 100; // > 0 customer pays, < 0 shop pays back

  // Price the new pieces whenever the list changes.
  useEffect(() => {
    if (settlement !== 'exchange' || !newCodes.length) { setNewQuote(null); return; }
    let live = true;
    api.post('/invoices/preview', { barcodes: newCodes, placeOfSupply: inv?.interState ? inv.placeOfSupply : undefined })
      .then((r) => { if (live) setNewQuote(r.data); })
      .catch((x) => { if (live) { setNewQuote(null); setMsg({ type: 'err', text: errMsg(x) }); } });
    return () => { live = false; };
  }, [newCodes, settlement]); // eslint-disable-line

  const resetForm = () => { setInv(null); setPick({}); setReason(''); setNo(''); setNewCodes([]); setNewCode(''); setNewQuote(null); setSettlement('refund'); };

  // Step 1: open the original bill
  const open = async (e) => {
    e.preventDefault();
    setInv(null); setPick({}); setNewCodes([]); setNewQuote(null);
    try {
      const b = (await api.get(`/invoices/by-no/${encodeURIComponent(no.trim())}`)).data;
      const used = new Set(list.filter((r) => r.invoiceNo === b.invoiceNo && r.status !== 'rejected').flatMap((r) => r.lines.map((l) => l.barcode)));
      setTaken(used); setInv(b); setMsg(null);
    } catch (x) { setMsg({ type: 'err', text: errMsg(x) }); }
  };
  const toggle = (l) => {
    if (taken.has(l.barcode)) return;
    const next = { ...pick };
    next[l.barcode] === undefined ? (next[l.barcode] = String(l.total)) : delete next[l.barcode];
    setPick(next);
  };

  const addNew = (e) => {
    e.preventDefault();
    const c = newCode.trim().toUpperCase();
    if (!c) return;
    if (newCodes.includes(c)) return setMsg({ type: 'err', text: `${c} is already added.` });
    if (pick[c] !== undefined || inv?.lines.some((l) => l.barcode === c)) return setMsg({ type: 'err', text: `${c} is on the old bill. Scan a different piece.` });
    setNewCodes([...newCodes, c]); setNewCode(''); setMsg(null);
  };

  // Steps 2-4: send for approval
  const submit = async () => {
    setBusy(true);
    try {
      await api.post('/returns', {
        invoiceNo: inv.invoiceNo, reason, settlement,
        refundMode: settlement === 'refund' ? refundMode : undefined,
        exchange: settlement === 'exchange' ? { barcodes: newCodes, payMode, estimate: newTotal } : undefined,
        items: Object.entries(pick).map(([barcode, v]) => ({ barcode, refundValue: Number(v) })),
      });
      resetForm();
      setMsg({ type: 'ok', text: settlement === 'exchange'
        ? 'Exchange sent for approval. The new bill is made when a manager approves it.'
        : 'Return sent for approval. Stock changes when a manager approves it.' });
      load();
    } catch (x) { setMsg({ type: 'err', text: errMsg(x) }); }
    finally { setBusy(false); }
  };

  const decide = async (r, what) => {
    try {
      const { data } = await api.post(`/returns/${r._id}/${what}`);
      if (what === 'reject') setMsg({ type: 'ok', text: 'Rejected' });
      else if (data.settlement === 'exchange') {
        const e = data.exchange || {};
        const tail = e.extraPaid > 0 ? ` Take ${money(e.extraPaid)} from the customer (${modeLabel(e.payMode)}).`
          : e.refundBack > 0 ? ` Pay back ${money(e.refundBack)} to the customer (${modeLabel(e.payMode)}).` : '';
        setMsg({ type: 'ok', text: `Exchange approved. New bill ${e.invoiceNo} is made.${tail}` });
      } else setMsg({ type: 'ok', text: `Approved. Give ${money(data.total)} back by ${modeLabel(data.refundMode)}. The pieces are now "returned, under check".` });
      load();
    } catch (x) { setMsg({ type: 'err', text: errMsg(x) }); }
  };

  const ready = Object.keys(pick).length && reason.trim() && (settlement !== 'exchange' || (newCodes.length && newQuote)) && !busy;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-extrabold text-ink">Returns and exchange</h1>
      <Notice msg={msg} />

      {can('returns.create') && (
        <section className="card space-y-4 p-4">
          <form onSubmit={open} className="flex items-end gap-2">
            <div><label className="label" htmlFor="bn">Original bill number</label><input id="bn" className="input !w-56" placeholder="INV-000001" value={no} onChange={(e) => setNo(e.target.value)} /></div>
            <button className="btn-primary">Open bill</button>
          </form>

          {inv && (
            <>
              <div>
                <div className="label">Pieces the customer is giving back</div>
                <div className="divide-y divide-paper-line rounded-md border border-paper-line">
                  {inv.lines.map((l) => {
                    const done = taken.has(l.barcode);
                    return (
                      <label key={l.barcode} className={`flex items-center gap-3 p-3 text-sm ${done ? 'opacity-50' : 'cursor-pointer'}`}>
                        <input type="checkbox" disabled={done} checked={pick[l.barcode] !== undefined} onChange={() => toggle(l)} />
                        <span className="flex-1"><span className="font-semibold">{l.name}</span> <span className="text-slate-500">{l.barcode}</span>{done && <span className="ml-2 text-xs font-semibold text-ruby">already returned / waiting</span>}</span>
                        <span>{money(l.total)}</span>
                        {pick[l.barcode] !== undefined && (
                          <input aria-label={`Value for ${l.barcode}`} className="input !w-28" inputMode="decimal" value={pick[l.barcode]} onClick={(e) => e.preventDefault()} onChange={(e) => setPick({ ...pick, [l.barcode]: e.target.value })} />
                        )}
                      </label>
                    );
                  })}
                </div>
              </div>

              <div><label className="label" htmlFor="rs">Reason</label><input id="rs" className="input" placeholder="e.g. size not fitting, wants a different design" value={reason} onChange={(e) => setReason(e.target.value)} /></div>

              {/* Return or exchange */}
              <div>
                <div className="label">What does the customer want?</div>
                <div className="grid max-w-xl grid-cols-2 gap-2" role="radiogroup">
                  {[['refund', 'Return', 'Give the money back'], ['exchange', 'Exchange', 'Take another piece instead']].map(([k, t, d]) => (
                    <button key={k} type="button" role="radio" aria-checked={settlement === k} onClick={() => setSettlement(k)}
                      className={`rounded-lg border p-3 text-left ${settlement === k ? 'border-ink bg-ink text-white' : 'border-paper-line bg-white hover:bg-paper-line/30'}`}>
                      <div className="font-bold">{t}</div><div className={`text-xs ${settlement === k ? 'text-white/80' : 'text-slate-500'}`}>{d}</div>
                    </button>
                  ))}
                </div>
              </div>

              {settlement === 'refund' && (
                <div className="grid gap-3 md:grid-cols-3">
                  <div><label className="label" htmlFor="rm">Refund paid by</label>
                    <select id="rm" className="input" value={refundMode} onChange={(e) => setRefundMode(e.target.value)}>{PAY_MODES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
                  <div className="md:col-span-2 self-end rounded-md bg-paper-line/40 p-3 text-sm">Refund to customer: <b>{money(credit)}</b> by <b>{modeLabel(refundMode)}</b></div>
                </div>
              )}

              {settlement === 'exchange' && (
                <div className="space-y-3 rounded-lg border border-paper-line p-3">
                  <form onSubmit={addNew} className="flex items-end gap-2">
                    <div className="flex-1"><label className="label" htmlFor="nc">New piece barcode</label><input id="nc" className="input" placeholder="Scan or type the new piece's tag" value={newCode} onChange={(e) => setNewCode(e.target.value)} /></div>
                    <button className="btn-ghost">Add piece</button>
                  </form>
                  {newCodes.length > 0 && (
                    <div className="divide-y divide-paper-line rounded-md border border-paper-line text-sm">
                      {newCodes.map((c) => {
                        const q = newQuote?.lines.find((l) => l.barcode === c);
                        return (
                          <div key={c} className="flex items-center gap-3 p-2.5">
                            <span className="flex-1"><span className="font-semibold">{q?.name || c}</span> <span className="text-slate-500">{c}{q ? ` · ${q.purity} · net ${q.netWeight} g` : ''}</span></span>
                            <span>{q ? money(q.price?.total) : '…'}</span>
                            <button type="button" className="text-xs font-semibold text-ruby underline" onClick={() => setNewCodes(newCodes.filter((x) => x !== c))}>Remove</button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {newQuote && (
                    <div className="grid gap-3 md:grid-cols-2">
                      <dl className="space-y-1 rounded-md bg-paper-line/40 p-3 text-sm">
                        <div className="flex justify-between"><dt>New pieces (with GST)</dt><dd>{money(newTotal)}</dd></div>
                        <div className="flex justify-between"><dt>Less: returned pieces</dt><dd>-{money(credit)}</dd></div>
                        <div className="flex justify-between border-t border-paper-line pt-1 font-extrabold">
                          <dt>{diff > 0 ? 'Customer pays' : diff < 0 ? 'Shop pays back' : 'Nothing to pay'}</dt><dd>{money(Math.abs(diff))}</dd>
                        </div>
                      </dl>
                      {diff !== 0 && (
                        <div><label className="label" htmlFor="pm">{diff > 0 ? 'Customer pays the difference by' : 'Shop pays back by'}</label>
                          <select id="pm" className="input" value={payMode} onChange={(e) => setPayMode(e.target.value)}>{PAY_MODES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                          <p className="mt-1 text-xs text-slate-500">Prices use today's rates. If the rate changes before approval, the difference is worked out again.</p></div>
                      )}
                    </div>
                  )}
                </div>
              )}

              <button className="btn-gold" disabled={!ready} onClick={submit}>{busy ? 'Sending…' : 'Send for approval'}</button>
            </>
          )}
        </section>
      )}

      <Table head={['Return', 'Bill', 'Pieces', 'Value', 'Type', 'Status', '']}>
        {list.map((r) => (
          <tr key={r._id} className="border-b border-paper-line">
            <td className="p-3 font-semibold">{r.returnNo}</td>
            <td className="p-3"><Link className="underline" to={`/invoices/no/${r.invoiceNo}`}>{r.invoiceNo}</Link></td>
            <td className="p-3">{r.lines.map((l) => l.barcode).join(', ')}</td>
            <td className="p-3">{money(r.total)}</td>
            <td className="p-3">{typeText(r)}</td>
            <td className="p-3 capitalize">{r.status === 'pending' ? 'Waiting for approval' : r.status}</td>
            <td className="p-3 text-right">
              {r.status === 'pending' && can('returns.approve') && (
                <div className="flex justify-end gap-2"><button className="btn-primary !px-3 !py-1" onClick={() => decide(r, 'approve')}>Approve</button><button className="btn-ghost !px-3 !py-1" onClick={() => decide(r, 'reject')}>Reject</button></div>
              )}
            </td>
          </tr>
        ))}
        {!list.length && <tr><td className="p-4 text-slate-500" colSpan={7}>No returns yet.</td></tr>}
      </Table>
    </div>
  );
}
