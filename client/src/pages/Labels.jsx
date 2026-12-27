import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import api, { errMsg } from '../api';
import { useAuth } from '../context/AuthContext';
import { Notice } from '../components/Bits';
import LabelCard from '../components/LabelCard';
import DualLabelPrint from '../components/DualLabelPrint';
import TripleLabelPrint from '../components/TripleLabelPrint';
import useLabelPrint from '../hooks/useLabelPrint';
import LabelPrintConfirmation from '../components/LabelPrintConfirmation';

// Labels are 50 x 25 mm, printed many per A4 page in a grid.
const LABEL_W = 50; // mm
const LABEL_H = 25; // mm
const GAP = 2;      // mm between labels
const PAGE_MARGIN = 8; // mm around the A4 page
const MAX_COLS = 5; // 1 to 5 labels in a row. Up to 3 fit on a portrait A4; 4 or 5 switch the page to landscape.
const PORTRAIT_MAX = 3;
const PAGE_SIZE = 200;
const isArtificialItem = (i) => i?.metal === 'artificial' || /^ART-/i.test(String(i?.sku || ''));
const displayPurity = (i) => (isArtificialItem(i) ? 'Artificial' : i?.purity || '');

export default function Labels() {
  const { settings } = useAuth();
  const [sp] = useSearchParams();
  const [q, setQ] = useState(sp.get('q') || '');
  const [items, setItems] = useState([]);
  const [cats, setCats] = useState([]);
  const [picked, setPicked] = useState({});
  const [msg, setMsg] = useState(null);
  const [cols, setCols] = useState(3);
  const [printFormat, setPrintFormat] = useState('a4');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [labelStatus, setLabelStatus] = useState('all');
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadingAll, setLoadingAll] = useState(false);
  const initialSearch = useRef(!!sp.get('q'));
  const print = useLabelPrint((ids) => {
    setPicked((current) => { const next = { ...current }; ids.forEach((id) => delete next[id]); return next; });
    setRefresh((value) => value + 1);
    setMsg({ type: 'ok', text: `Print status saved for ${ids.length} label${ids.length === 1 ? '' : 's'}.` });
  });

  useEffect(() => { api.get('/categories').then((r) => setCats(r.data)); }, []);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setItems([]);
    api.get('/items', { params: { q, status: 'available', labelStatus, limit: PAGE_SIZE, page } }).then((r) => {
      if (!active) return;
      const count = Number(r.headers['x-total-count']) || 0;
      const lastPage = Math.max(1, Math.ceil(count / PAGE_SIZE));
      if (page > lastPage) { setPage(lastPage); return; }
      setTotal(count);
      setItems(r.data);
      setLoading(false);
      if (initialSearch.current && r.data.length === 1) setPicked((current) => ({ ...current, [r.data[0]._id]: r.data[0] }));
      initialSearch.current = false;
    }).catch((e) => { if (active) { setLoading(false); setMsg({ type: 'err', text: errMsg(e) }); } });
    return () => { active = false; };
  }, [q, labelStatus, page, refresh]);

  const chosen = Object.values(picked);
  const unprintedShown = items.filter((item) => !item.labelPrintCount);
  const allShownSelected = unprintedShown.length > 0 && unprintedShown.every((i) => picked[i._id]);
  const toggleAllShown = () => setPicked((current) => {
    const next = { ...current };
    for (const item of unprintedShown) {
      if (allShownSelected) delete next[item._id];
      else next[item._id] = item;
    }
    return next;
  });

  const printAllMatching = async () => {
    if (loadingAll || print.pending) return;
    setLoadingAll(true);
    setMsg(null);
    try {
      const all = [];
      const ids = new Set();
      let expected;
      for (let currentPage = 1; ; currentPage += 1) {
        const response = await api.get('/items', { params: { q, status: 'available', labelStatus, limit: PAGE_SIZE, page: currentPage } });
        const count = Number(response.headers['x-total-count']);
        if (!Number.isFinite(count) || (expected !== undefined && count !== expected)) throw new Error('Label list changed while loading. Please try again.');
        expected = count;
        for (const item of response.data) if (!ids.has(item._id)) { ids.add(item._id); all.push(item); }
        if (currentPage * PAGE_SIZE >= expected) break;
        if (!response.data.length) throw new Error('Could not load all labels. Please try again.');
      }
      if (all.length !== expected) throw new Error('Label list changed while loading. Please try again.');
      if (!all.length) { setMsg({ type: 'err', text: 'No labels match the current filters.' }); return; }
      flushSync(() => setPicked(Object.fromEntries(all.map((item) => [item._id, item]))));
      // Let the barcode SVG effects finish before opening the print dialog.
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      print.startPrint(all);
    } catch (e) {
      setMsg({ type: 'err', text: e.response ? errMsg(e) : (e.message || 'Could not load all labels.') });
    } finally { setLoadingAll(false); }
  };

  // Page setup and grid layout for printing only.
  const printCss = printFormat === 'a4' ? `@media print {
    @page { size: A4 ${cols > PORTRAIT_MAX ? 'landscape' : 'portrait'}; margin: ${PAGE_MARGIN}mm; }
    #labels { display: grid !important; grid-template-columns: repeat(${cols}, ${LABEL_W}mm); gap: ${GAP}mm; justify-content: start; }
    #labels .lbl { width: ${LABEL_W}mm; height: ${LABEL_H}mm; overflow: hidden; break-inside: avoid; page-break-inside: avoid; }
    #labels .lbl * { break-after: auto !important; page-break-after: auto !important; }
  }` : '';

  return (
    <div className="space-y-4">
      <div className="print:hidden space-y-4">
        <h1 className="text-2xl font-extrabold text-ink">Labels</h1>
        <Notice msg={msg} />
        <div className="flex flex-wrap items-center gap-3">
          <input aria-label="Search" className="input !w-72" placeholder="Search barcode, name or SKU" value={q} disabled={loadingAll} onChange={(e) => { setQ(e.target.value); setPage(1); initialSearch.current = false; }} />
          <select aria-label="Print status" className="input !w-40" value={labelStatus} disabled={loadingAll} onChange={(e) => { setLabelStatus(e.target.value); setPage(1); }}>
            <option value="all">All labels</option><option value="unprinted">Not printed</option><option value="printed">Printed</option>
          </select>
          <button className="btn-primary" disabled={loadingAll || !unprintedShown.length} onClick={toggleAllShown}>{allShownSelected ? 'Deselect unprinted on page' : 'Select unprinted on page'}</button>
          {chosen.length > 0 && <button className="btn-ghost" disabled={loadingAll} onClick={() => setPicked({})}>Clear selection ({chosen.length})</button>}
          <label className="flex items-center gap-2 text-sm text-slate-600">
            Print Format
            <select aria-label="Print Format" className="input !w-48" value={printFormat} disabled={loadingAll} onChange={(e) => setPrintFormat(e.target.value)}>
              <option value="a4">A4</option>
              <option value="dual">Standard Dual (2 x 1)</option>
              <option value="triple">Standard Triple (3 x 1)</option>
            </select>
          </label>
          {printFormat === 'a4' && <label className="flex items-center gap-2 text-sm text-slate-600">
            Labels across
            <select aria-label="Labels across" className="input !w-20" value={cols} disabled={loadingAll} onChange={(e) => setCols(Number(e.target.value))}>
              {Array.from({ length: MAX_COLS }, (_, n) => n + 1).map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>}
          <button className="btn-primary" disabled={loadingAll || !chosen.length || !!print.pending} onClick={() => print.startPrint(chosen)}>Print {chosen.length || ''} label{chosen.length === 1 ? '' : 's'}</button>
          <button className="btn-primary" disabled={loading || loadingAll || !total || !!print.pending} onClick={printAllMatching}>{loadingAll ? 'Preparing all labels…' : 'Print all labels'}</button>
        </div>
        <LabelPrintConfirmation {...print} />
        <p className="text-xs text-slate-500">Print status is tracked from this feature onward; older labels without a recorded confirmation appear as not printed.</p>
        {printFormat === 'a4' && <p className="text-xs text-slate-500">Each label is {LABEL_W} × {LABEL_H} mm, printed many to an A4 page. {cols > PORTRAIT_MAX ? 'With 4 or 5 in a row the page prints in landscape. ' : ''}In the print window choose A4, Margins: Default, Scale: 100%.</p>}
        {printFormat === 'triple' && <p className="text-xs text-slate-500">33 × 15 mm labels, three per 105 × 15 mm page. Print at 100% scale with no margins; set the 2–3 mm vertical gap in the printer driver.</p>}

        <ul className="card divide-y divide-paper-line text-sm">
          {items.map((i) => <li key={i._id}><label className="flex cursor-pointer flex-wrap items-center gap-3 p-3"><input type="checkbox" disabled={loadingAll} checked={!!picked[i._id]} onChange={() => setPicked((current) => { const next = { ...current }; if (next[i._id]) delete next[i._id]; else next[i._id] = i; return next; })} /><b>{i.barcode}</b><span>{i.name}</span><span className="text-slate-500">{displayPurity(i)}{isArtificialItem(i) ? '' : ` · ${i.netWeight} g`}</span><span className="ml-auto text-xs">{i.labelPrintCount ? `Printed ${i.labelPrintCount} time(s)${i.labelLastPrintedAt ? ` · ${new Date(i.labelLastPrintedAt).toLocaleString()}` : ''} · Reprint available` : 'Not printed'}</span></label></li>)}
          {!items.length && <li className="p-4 text-slate-500">{loading ? 'Loading labels…' : 'No available pieces found.'}</li>}
        </ul>
        <div className="flex items-center gap-3 text-sm"><button className="btn-ghost" disabled={loading || loadingAll || page <= 1} onClick={() => setPage((value) => value - 1)}>Previous</button><span>Page {page} of {Math.max(1, Math.ceil(total / PAGE_SIZE))} · {total} items</span><button className="btn-ghost" disabled={loading || loadingAll || page * PAGE_SIZE >= total} onClick={() => setPage((value) => value + 1)}>Next</button></div>
      </div>

      <div id="labels" className="hidden">
        {printFormat === 'a4' && <style>{printCss}</style>}
        {chosen.map((i) => (
          <div key={i._id} className="lbl">
            <LabelCard shop={settings.shopName} name={i.name} purity={displayPurity(i)} netWeight={i.netWeight} sku={i.sku} barcode={i.barcode} category={i.category} attrs={i.attrs} categories={cats} artificial={isArtificialItem(i)} />
          </div>
        ))}
      </div>
      {printFormat === 'dual' && <DualLabelPrint items={chosen} shop={settings.shopName} categories={cats} />}
      {printFormat === 'triple' && <TripleLabelPrint items={chosen} shop={settings.shopName} />}
    </div>
  );
}
