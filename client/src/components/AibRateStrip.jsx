import useAibRates from '../hooks/useAibRates';

export default function AibRateStrip() {
  const { data, error } = useAibRates();

  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-[#efe6d6] pt-2 text-sm">
      <span className="text-[10px] font-bold uppercase tracking-wide text-stone-500">
        Live market (AIB Nagpur)
      </span>

      {!data && error && <span className="text-xs text-stone-500">Rates unavailable</span>}
      {!data && !error && <span className="text-xs text-stone-400">Loading…</span>}

      {data?.rates?.map((r) => (
        <span key={r.name} className="whitespace-nowrap">
          {r.name}{' '}
          <b className="text-[#4a1424]">₹{Number(r.price).toLocaleString('en-IN')}</b>{' '}
          <span className="text-xs text-stone-500">{r.unit}</span>
        </span>
      ))}

      {data && (data.stale || error) && (
        <span className="text-[11px] font-semibold text-[#9b1c1c]">⚠ Stale</span>
      )}
    </div>
  );
}
