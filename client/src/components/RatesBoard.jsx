import { useEffect, useState, useCallback } from 'react';
import api from '../api';

const MAROON = '#4a1424';
const card = 'rounded-2xl border border-[#efe6d6] bg-white shadow-[0_1px_3px_rgba(74,20,36,0.06)]';

export default function RatesBoard() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/aib-gold-rates');
      setData(res.data);
      setError(false);
    } catch {
      setError(true); // junna data tasach rahto
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(load, 60_000);
    return () => clearInterval(id);
  }, [load]);

  return (
    <div className={`${card} p-5`}>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-lg font-bold" style={{ color: MAROON }}>
          Live Bullion Rates {data?.source && <span className="ml-2 text-xs font-medium text-stone-500">({data.source})</span>}
        </h2>
        <button onClick={load} disabled={loading}
          className="rounded-xl border border-[#e2d5bc] bg-white px-3 py-1.5 text-xs font-semibold hover:bg-[#f6ead0] disabled:opacity-50">
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      {!data && error && <p className="text-sm text-stone-500">Rates unavailable</p>}
      {!data && !error && <p className="text-sm text-stone-400">Loading…</p>}

      {data && (
        <>
          {(data.stale || error) && <p className="mb-2 text-xs font-semibold text-[#9b1c1c]">⚠ Stale rates (last successful)</p>}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {data.rates.map((r) => (
              <div key={r.name} className="rounded-xl bg-[#faf4e8] p-3">
                <div className="text-[11px] text-stone-500">{r.name}</div>
                <div className="text-xl font-extrabold" style={{ color: MAROON }}>₹{r.price.toLocaleString('en-IN')}</div>
                <div className="text-[10px] text-stone-500">{r.unit}</div>
              </div>
            ))}
          </div>
          {data.updatedAt && <p className="mt-2 text-[11px] text-stone-400">{data.updatedAt}</p>}
        </>
      )}
    </div>
  );
}
