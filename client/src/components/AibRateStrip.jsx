import useAibRates from '../hooks/useAibRates';

const time = (iso) => (iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : '');

// Live market rates from allindiabullion.com, refreshed every minute. For reference only:
// the shop's billing rates are set on the Daily Rates page.
export default function AibRateStrip() {
  const { data, error, loading, reload } = useAibRates();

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

      <div className="ml-auto flex shrink-0 items-center gap-2 whitespace-nowrap">
        {data && (
          <span className="text-[11px] text-stone-500">
          {data.stale || error
            ? <span className="font-semibold text-[#9b1c1c]">⚠ Old rates (last updated {time(data.fetchedAt)})</span>
              : <>Updated {time(data.fetchedAt)}</>}
          </span>
        )}
        <button type="button" onClick={() => reload(true)} disabled={loading} aria-label="Refresh live market rates" title="Refresh live market rates"
            className="rounded-md border border-[#e2d5bc] bg-white p-1.5 text-stone-600 hover:bg-[#faf4e8] disabled:cursor-wait disabled:opacity-60">
            <svg className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M20 7v5h-5M4 17v-5h5" />
              <path d="M5.6 9A7 7 0 0 1 18 6l2 6M4 12l2 6a7 7 0 0 0 12.4-3" />
            </svg>
        </button>
      </div>
    </div>
  );
}
