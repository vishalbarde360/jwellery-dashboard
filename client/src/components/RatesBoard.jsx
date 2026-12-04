import { useEffect, useState, useCallback } from 'react';

const API = import.meta.env.VITE_API_URL || '';

export default function RatesBoard() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API}/api/aib-gold-rates`);
      if (!res.ok) throw new Error();
      setData(await res.json());
      setError(false);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(load, 60_000);
    return () => clearInterval(id);
  }, [load]);

  if (!data && error) return <p>Rates unavailable</p>;
  if (!data) return <p>Loading...</p>;

  return (
    <div>
      <button onClick={load} disabled={loading}>
        {loading ? 'Refreshing...' : 'Refresh'}
      </button>
      {(data.stale || error) && <span> ⚠ Stale rates (last successful)</span>}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        {data.rates.map((r) => (
          <div key={r.name} style={{ border: '1px solid #ccc', padding: 12, borderRadius: 8 }}>
            <h4>{r.name}</h4>
            <b>₹{r.price.toLocaleString('en-IN')}</b> <small>{r.unit}</small>
          </div>
        ))}
      </div>
      <small>{data.source} {data.updatedAt && `• ${data.updatedAt}`}</small>
    </div>
  );
}
