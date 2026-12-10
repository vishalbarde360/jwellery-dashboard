import { useEffect, useState, useCallback } from 'react';
import api from '../api';

export default function useAibRates(intervalMs = 60000) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (force = false) => {
    setLoading(true);
    try {
      const res = await api.get('/aib-gold-rates', force ? { params: { refresh: 'true' } } : undefined);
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
    const id = setInterval(load, intervalMs);
    return () => clearInterval(id);
  }, [load, intervalMs]);

  return { data, error, loading, reload: load };
}
