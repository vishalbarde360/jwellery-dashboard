import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { errMsg } from '../api';
import { money } from '../status';

const MAROON = '#4a1424';
const MAX_AGE_MS = 15 * 60 * 1000; // rates copied more than 15 minutes ago are not saved

// ---------------------------------------------------------------------------------------------
// Reads what the "Avira Rates" bookmark copied from allindiabullion.com and turns it into
// per-gram rates: [{ metal: 'gold', purity: '22K', perGram: 11812 }, ...]
// ---------------------------------------------------------------------------------------------
const num = (s) => {
  const n = Number(String(s).replace(/[^\d.]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
};
const PER_GRAM = { g1: 1, g: 1, g10: 10, g100: 100, kg1: 1000, kg: 1000 };

function fromTags(tags) {
  // tag key looks like "gold.22k.g1" = gold, 22K, per 1 gram
  const best = new Map(); // "gold|22K" -> { perGram, rank }
  for (const [key, text] of tags || []) {
    const parts = String(key).toLowerCase().split('.');
    const metal = parts[0];
    if (metal !== 'gold' && metal !== 'silver') continue;
    const unit = parts.find((p) => PER_GRAM[p]) || (metal === 'silver' ? 'kg1' : 'g1');
    let purity = parts.find((p) => /^\d{1,2}k$/.test(p) || /^\d{3}$/.test(p)) || (metal === 'silver' ? '999' : '');
    if (!purity) continue;
    purity = /k$/.test(purity) ? purity.toUpperCase() : purity;
    const value = num(text);
    if (!value) continue;
    const perGram = Math.round((value / PER_GRAM[unit]) * 100) / 100;
    const rank = unit === 'g1' ? 0 : 1; // prefer the figure that is already per gram
    const id = `${metal}|${purity}`;
    if (!best.has(id) || rank < best.get(id).rank) best.set(id, { metal, purity, perGram, rank });
  }
  return [...best.values()].map(({ metal, purity, perGram }) => ({ metal, purity, perGram }));
}

function fromText(text) {
  // Used only when the page has no tagged numbers: "24K / 1,21,625 / per 10g" and "RETAIL 999 / SILVER / ₹1,50,350"
  const lines = String(text || '').split('\n').map((l) => l.trim()).filter(Boolean);
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    if (/^\d{1,2}K$/i.test(lines[i]) && num(lines[i + 1]) && /per\s*10\s*g/i.test(lines[i + 2] || '')) {
      out.push({ metal: 'gold', purity: lines[i].toUpperCase(), perGram: Math.round(num(lines[i + 1]) / 10) });
    }
    if (/^RETAIL 999$/i.test(lines[i]) && /^SILVER$/i.test(lines[i + 1] || '') && num(lines[i + 2])) {
      if (!out.some((r) => r.metal === 'silver')) out.push({ metal: 'silver', purity: '999', perGram: Math.round(num(lines[i + 2]) / 10) / 100 });
    }
  }
  return out;
}

// Keep only believable figures, so a wrong number on the page can never reach billing.
const sane = (r) => (r.metal === 'gold' ? r.perGram > 1000 && r.perGram < 100000 : r.perGram > 20 && r.perGram < 5000);
const order = (r) => (r.metal === 'gold' ? 100 - parseInt(r.purity, 10) : 200);

function readPayload() {
  try {
    const raw = decodeURIComponent(window.location.hash.slice(1));
    if (!raw) return { error: 'No rates were sent. Open allindiabullion.com and click the "Avira Rates" bookmark there.' };
    const p = JSON.parse(raw);
    if (!/allindiabullion\.com$/i.test(p.src || '')) return { error: 'These rates did not come from allindiabullion.com.' };
    if (!p.at || Date.now() - p.at > MAX_AGE_MS) return { error: 'These rates are more than 15 minutes old. Click the bookmark again on the live page.' };
    const list = (p.tags?.length ? fromTags(p.tags) : fromText(p.text)).filter(sane).sort((a, b) => order(a) - order(b));
    if (!list.length) return { error: 'No rates could be read from the page. Wait for the page to finish loading, then click the bookmark again.' };
    return { list, at: p.at };
  } catch {
    return { error: 'The copied rates could not be read. Click the bookmark again.' };
  }
}

// ---------------------------------------------------------------------------------------------
// Page: saves the rates straight away (one click), asks only when a rate jumps more than the shop's limit.
// ---------------------------------------------------------------------------------------------
export default function RatesImport() {
  const [rows, setRows] = useState([]); // { metal, purity, perGram, status: 'saving'|'saved'|'skipped'|'error', note }
  const [error, setError] = useState('');
  const [copiedAt, setCopiedAt] = useState(null);
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return; // React dev mode runs effects twice; save only once
    ran.current = true;
    const { list, at, error: e } = readPayload();
    // Remove the rates from the address bar, so a refresh cannot save them a second time.
    window.history.replaceState(null, '', window.location.pathname);
    if (e) { setError(e); return; }
    setCopiedAt(at);
    setRows(list.map((r) => ({ ...r, status: 'saving' })));

    (async () => {
      const done = [];
      const big = [];
      for (const r of list) {
        try {
          await api.post('/rates', { metal: r.metal, purity: r.purity, perGram: r.perGram });
          done.push({ ...r, status: 'saved' });
        } catch (x) {
          if (x.response?.status === 409 && x.response.data?.needsConfirm) big.push({ ...r, info: x.response.data });
          else done.push({ ...r, status: 'error', note: errMsg(x) });
        }
      }
      // Big jumps: one question for all of them together.
      if (big.length) {
        const text = big.map((b) => `${b.metal} ${b.purity}: ${money(b.info.previous)} → ${money(b.perGram)} (${b.info.changePercent > 0 ? '+' : ''}${b.info.changePercent}%)`).join('\n');
        const ok = window.confirm(`These rates changed more than your limit:\n\n${text}\n\nSave them anyway?`);
        for (const b of big) {
          if (!ok) { done.push({ ...b, status: 'skipped', note: 'Big change, not saved' }); continue; }
          try { await api.post('/rates', { metal: b.metal, purity: b.purity, perGram: b.perGram, confirm: true }); done.push({ ...b, status: 'saved', note: `Confirmed (${b.info.changePercent}%)` }); }
          catch (x) { done.push({ ...b, status: 'error', note: errMsg(x) }); }
        }
      }
      setRows(done.sort((a, b) => order(a) - order(b)));
      window.dispatchEvent(new Event('rates-updated')); // the rate strip at the top refreshes at once
    })();
  }, []);

  const saved = rows.filter((r) => r.status === 'saved').length;
  const busy = rows.some((r) => r.status === 'saving');

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-4 md:p-6">
      <h1 className="text-2xl font-extrabold" style={{ color: MAROON }}>Rates from All India Bullion</h1>

      {error && <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-800">{error}</div>}

      {!error && (
        <div className={`rounded-lg p-4 text-sm font-semibold ${busy ? 'bg-amber-50 text-amber-800' : 'bg-green-50 text-green-800'}`}>
          {busy ? 'Saving rates…' : `${saved} rate${saved === 1 ? '' : 's'} saved. Billing uses them from now on.`}
          {copiedAt && <div className="mt-0.5 text-xs font-normal">Copied from the live page at {new Date(copiedAt).toLocaleTimeString('en-IN')}</div>}
        </div>
      )}

      {rows.length > 0 && (
        <table className="w-full overflow-hidden rounded-lg border border-[#ece2d0] bg-white text-sm">
          <thead className="bg-[#fbf1d8] text-left text-xs text-stone-600"><tr><th className="p-2.5">Metal & purity</th><th className="p-2.5 text-right">Rate per gram</th><th className="p-2.5">Status</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.metal}-${r.purity}`} className="border-t border-[#f3ebdc]">
                <td className="p-2.5 font-semibold capitalize">{r.metal} {r.purity}</td>
                <td className="p-2.5 text-right font-bold">{money(r.perGram)}</td>
                <td className={`p-2.5 text-xs font-semibold ${r.status === 'saved' ? 'text-green-700' : r.status === 'saving' ? 'text-amber-700' : 'text-red-700'}`}>
                  {r.status === 'saved' ? 'Saved' : r.status === 'saving' ? 'Saving…' : r.status === 'skipped' ? 'Not saved' : 'Error'}{r.note ? ` · ${r.note}` : ''}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <div className="flex gap-2">
        <Link to="/rates" className="rounded-lg px-4 py-2 text-sm font-bold text-white" style={{ background: MAROON }}>Open Daily Rates</Link>
        <Link to="/billing" className="rounded-lg border border-[#e2d5bc] bg-white px-4 py-2 text-sm font-bold">Go to Billing</Link>
      </div>
    </div>
  );
}
