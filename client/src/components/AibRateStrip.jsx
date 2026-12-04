import useAibRates from '../hooks/useAibRates';

const time = (iso) => (iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : '');

// Live market rates from allindiabullion.com, refreshed every minute. For reference only:
// the shop's billing rates are set on the Daily Rates page.
export default function AibRateStrip() {
  const { data, error } = useAibRates();

  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-[#efe6d6] pt-2 text-sm">
      <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-stone-500">
        <span className={`inline-block h-2 w-2 rounded-full ${data && !data.stale && !error ? 'animate-pulse bg-green-600' : 'bg-stone-400'}`} />
        Live market · All India Bullion
      </span>

      {!data && error && <span className="text-xs text-stone-500">Rates unavailable right now. Trying again every minute.</span>}
      {!data && !error && <span className="text-xs text-stone-400">Loading…</span>}

      {data?.rates?.map((r) => (
        <span key={r.name} className="whitespace-nowrap">
          <span className="text-stone-600">{r.name}</span>{' '}
          <b className="text-[#4a1424]">₹{Number(r.price).toLocaleString('en-IN')}</b>
          <span className="text-xs text-stone-500">{r.unit}</span>
        </span>
      ))}

      {data && (
        <span className="ml-auto whitespace-nowrap text-[11px] text-stone-500">
          {data.stale || error
            ? <span className="font-semibold text-[#9b1c1c]">⚠ Old rates (last updated {time(data.fetchedAt)})</span>
            : <>Updated {time(data.fetchedAt)}</>}
        </span>
      )}
    </div>
  );
}
