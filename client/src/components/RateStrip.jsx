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
    <li className="flex shrink-0 items-baseline gap-2">
      <span className="text-sm font-semibold capitalize text-slate-600">{label}</span>
      <span className={`text-base font-extrabold ${est ? 'text-gold-deep/70' : 'text-gold-deep'}`}>
        {value ? `${est ? '~' : ''}₹${value.toLocaleString('en-IN')}` : 'Not set'}
      </span>
      <span className="text-xs text-slate-500">per g{est ? ' (est.)' : ''}</span>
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
  const row = (copy) => (
    <ul className="flex shrink-0 items-center gap-x-8 pr-8" aria-hidden={copy || undefined}>
      {items.map((it) => <Item key={`${copy ? 'b' : 'a'}-${it.key}`} label={it.label} value={it.value} est={it.est} />)}
    </ul>
  );

  // Moving ticker: the list is shown twice side by side and slides left in a loop, with no scroll bar.
  // It stops while the mouse is on it, and stands still for people who turn off motion in their system settings.
  return (
    <div className="rate-ticker relative overflow-hidden py-0.5"
      style={{ maskImage: 'linear-gradient(90deg, transparent, #000 3%, #000 97%, transparent)', WebkitMaskImage: 'linear-gradient(90deg, transparent, #000 3%, #000 97%, transparent)' }}>
      <style>{`
        @keyframes rate-ticker-move { from { transform: translateX(0); } to { transform: translateX(-50%); } }
        .rate-ticker-track { animation: rate-ticker-move ${Math.max(20, items.length * 4)}s linear infinite; }
        .rate-ticker:hover .rate-ticker-track { animation-play-state: paused; }
        @media (prefers-reduced-motion: reduce) { .rate-ticker-track { animation: none; flex-wrap: wrap; } .rate-ticker-track > ul:last-child { display: none; } }
      `}</style>
      <div className="rate-ticker-track flex w-max whitespace-nowrap">
        {row(false)}
        {row(true)}
      </div>
    </div>
  );
}
