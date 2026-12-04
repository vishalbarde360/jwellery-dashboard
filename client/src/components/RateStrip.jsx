import { useEffect, useState } from 'react';
import api from '../api';

// Kontye karat ticker madhe dakhvaychet. Badalaych asel tar fakt hi line badla.
const KARATS = [24, 22, 20, 18, 14, 9]; // 22,21,20,...,9
// Sagle 22 te 9 pahije tar: const KARATS = Array.from({ length: 14 }, (_, i) => 22 - i);

// "22K" / 22 / "22" -> 22
const karatOf = (purity) => {
  const m = String(purity).match(/(\d+)/);
  return m ? Number(m[1]) : null;
};

function Item({ label, value, est }) {
  return (
    <li className="flex shrink-0 items-baseline gap-1" title={est ? 'Estimated from the saved rate' : undefined}>
      <span className="text-[11px] font-semibold capitalize text-slate-600">{label}</span>
      <span className={`text-[13px] font-extrabold ${est ? 'text-gold-deep/70' : 'text-gold-deep'}`}>
        {value ? `${est ? '~' : ''}₹${value.toLocaleString('en-IN')}` : 'Not set'}
      </span>
      <span className="text-[10px] text-slate-500">/g</span>
    </li>
  );
}

// Today's metal rates, always visible at the top of every screen.
export default function RateStrip() {
  const [rates, setRates] = useState([]);
 useEffect(() => {
  const load = () => api.get('/rates/latest').then((r) => setRates(r.data)).catch(() => {});
  load();
  const t = setInterval(load, 30000);               // dar 30 sec la refresh
  window.addEventListener('rates-updated', load);   // rate save zalyavar lagech refresh
  return () => { clearInterval(t); window.removeEventListener('rates-updated', load); };
}, []);

  if (!rates.length) return <span className="text-sm text-slate-500">Today's rates not set</span>;

  // DB madhe save aslele gold rates: { 22: 13000, 18: 9994 }
  const saved = {};
  rates.forEach((r) => {
    if (String(r._id.metal).toLowerCase() === 'gold') {
      const k = karatOf(r._id.purity);
      if (k) saved[k] = r.perGram;
    }
  });

  // 24K (pure) rate, kontya pan saved karat varun kadhla (22K la priority)
  const baseK = saved[22] ? 22 : Object.keys(saved).map(Number).sort((a, b) => b - a)[0];
  const pure = baseK ? (saved[baseK] * 24) / baseK : null;

  const gold = KARATS.map((k) => {
    if (saved[k]) return { k, value: saved[k], est: false };
    if (pure) return { k, value: Math.round((pure * k) / 24), est: true };
    return { k, value: null, est: false };
  });

  const others = rates.filter((r) => String(r._id.metal).toLowerCase() !== 'gold');

  const items = [
    ...others.map((r) => ({ key: `${r._id.metal}-${r._id.purity}`, label: `${r._id.metal} ${r._id.purity}`, value: r.perGram, est: false })),
    ...gold.map((g) => ({ key: `gold-${g.k}`, label: `Gold ${g.k}K`, value: g.value, est: g.est })),
  ];
  // Fixed strip on one line: no movement and no scroll bar. "~" marks a rate estimated from the saved one.
  return (
    <ul className="flex flex-nowrap items-center gap-x-4 overflow-hidden whitespace-nowrap">
      {items.map((it) => <Item key={it.key} label={it.label} value={it.value} est={it.est} />)}
    </ul>
  );
}
