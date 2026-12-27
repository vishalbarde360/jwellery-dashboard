import { useState } from 'react';
import { money } from '../status';
import { fmtDateTime } from '../format';
import { useAuth } from '../context/AuthContext';
import aviraLogo from '../assets/Avira_logo.png';


const n2 = (v) => Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const w3 = (v) => (v === undefined || v === null || v === '' ? '' : Number(v).toFixed(3));
const hsnOf = (l) => l.hsn || (l.artificial || l.metal === 'artificial' ? '7117' : '7113');
const taxableOf = (l) => Number(l.breakup?.subtotal ?? l.total ?? 0);
// Making + wastage charged on the piece (rupees), and how it was set ("16%", "₹500/g", "Fixed")
const makingOf = (l) => Number(l.breakup?.making || 0) + Number(l.breakup?.wastage || 0);
const makingHow = (l) => {
  const c = l.charges || {};
  if (c.makingType === 'percent') return `${c.makingValue}%`;
  if (c.makingType === 'per_gram') return `₹${c.makingValue}/g`;
  return '';
};

// Amount in words, Indian system (lakh, crore). 24500 -> "Twenty Four Thousand Five Hundred Rupees Only"
const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const two = (n) => (n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`);
const three = (n) => [n >= 100 ? `${ONES[Math.floor(n / 100)]} Hundred` : '', two(n % 100)].filter(Boolean).join(' ');
export function amountInWords(amount) {
  const total = Math.round(Number(amount || 0) * 100);
  let r = Math.floor(total / 100);
  const p = total % 100;
  if (!r && !p) return 'Zero Rupees Only';
  const parts = [];
  const crore = Math.floor(r / 10000000); r %= 10000000;
  const lakh = Math.floor(r / 100000); r %= 100000;
  const thousand = Math.floor(r / 1000); r %= 1000;
  if (crore) parts.push(`${three(crore)} Crore`);
  if (lakh) parts.push(`${two(lakh)} Lakh`);
  if (thousand) parts.push(`${two(thousand)} Thousand`);
  if (r) parts.push(three(r));
  const rupees = parts.length ? `${parts.join(' ')} Rupees` : '';
  const paise = p ? `${two(p)} Paise` : '';
  return `${[rupees, paise].filter(Boolean).join(' and ')} Only`;
}


// Returns and exchanges done against this bill (completed only).
const MODE_NAME = { cash: 'cash', upi: 'UPI', card: 'card', bank: 'bank transfer' };
const inr = (v) => `Rs. ${n2(v)}`;
// barcode -> short tag shown under the piece: "Returned RET-000002" / "Exchanged RET-000003 → INV-000018"
function returnedMap(returns = []) {
  const out = {};
  for (const r of returns) for (const l of r.lines || []) {
    out[l.barcode] = r.settlement === 'exchange' ? `Exchanged ${r.returnNo}${r.exchange?.invoiceNo ? ` → ${r.exchange.invoiceNo}` : ''}` : `Returned ${r.returnNo}`;
  }
  return out;
}
// One line per return / exchange for the Narration, plus a line on a bill that was itself made by exchange.
function changeNotes(invoice, returns = []) {
  const notes = [];
  if (invoice.exchangeOf?.invoiceNo) notes.push(`Exchange against bill ${invoice.exchangeOf.invoiceNo} (${invoice.exchangeOf.returnNo})`);
  for (const r of returns) {
    const codes = (r.lines || []).map((l) => l.barcode).join(', ');
    if (r.settlement === 'exchange') {
      const e = r.exchange || {};
      const tail = e.extraPaid > 0 ? `, customer paid ${inr(e.extraPaid)} by ${MODE_NAME[e.payMode] || e.payMode}`
        : e.refundBack > 0 ? `, ${inr(e.refundBack)} paid back by ${MODE_NAME[e.payMode] || e.payMode}` : '';
      notes.push(`${r.returnNo}: ${codes} exchanged for ${inr(r.total)}, new bill ${e.invoiceNo || ''}${tail}`);
    } else if (r.settlement === 'credit_note') {
      notes.push(`${r.returnNo}: ${codes} returned, credit note ${r.creditNoteNo || ''} for ${inr(r.total)}`);
    } else {
      notes.push(`${r.returnNo}: ${codes} returned, ${inr(r.total)} refunded by ${MODE_NAME[r.refundMode] || r.refundMode}`);
    }
  }
  return notes;
}

/* ───────────────────────── A4 tax invoice (same layout as the shop's printed bill) ───────────────────────── */
const BROWN = '#3b2414';
const GOLD_TEXT = '#f4c95d';

const fmtDate = (d, tz) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(d));
const fmtShortDate = (d, tz) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: '2-digit', month: '2-digit', year: '2-digit' }).format(new Date(d));
const fmtTime = (d, tz) => new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true }).format(new Date(d)).replace(/\s/g, '');

// Gold necklace drawing for the left of the header (drawn in code, no image file needed).
function NecklaceArt({ className = '' }) {
  const beads = Array.from({ length: 13 }, (_, i) => {
    const t = Math.PI * (0.08 + (0.84 * i) / 12);
    return [60 - 50 * Math.cos(t), 8 + 38 * Math.sin(t)];
  });
  return (
    <svg viewBox="0 0 120 80" className={className} aria-hidden>
      <defs>
        <linearGradient id="nkGold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff1b8" /><stop offset=".45" stopColor="#e9b949" /><stop offset="1" stopColor="#9a6512" /></linearGradient>
        <radialGradient id="nkRuby" cx=".35" cy=".35" r=".7"><stop offset="0" stopColor="#ff8a8a" /><stop offset="1" stopColor="#8b0a1a" /></radialGradient>
      </defs>
      <path d="M8 6 Q60 80 112 6" fill="none" stroke="url(#nkGold)" strokeWidth="3" />
      <path d="M14 6 Q60 70 106 6" fill="none" stroke="url(#nkGold)" strokeWidth="1.4" />
      {beads.map(([x, y], i) => (
        <g key={i}>
          <circle cx={x} cy={y} r={i % 2 ? 3.2 : 4.2} fill="url(#nkGold)" stroke="#7a4a0c" strokeWidth=".5" />
          {i % 2 === 0 && <circle cx={x} cy={y} r="1.6" fill="url(#nkRuby)" />}
        </g>
      ))}
      <path d="M60 46 L70 58 L60 76 L50 58 Z" fill="url(#nkGold)" stroke="#7a4a0c" strokeWidth=".8" />
      <circle cx="60" cy="60" r="4.5" fill="url(#nkRuby)" stroke="#fff1b8" strokeWidth=".8" />
    </svg>
  );
}

// Right-side logo: gold ring frame with a soft glow. With no logo uploaded, shows the shop's initials.
function LogoBadge({ logo, name }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  return (
    <div className="relative h-[84px] w-[84px] shrink-0 rounded-full p-[3px]"
      style={{ background: 'conic-gradient(from 200deg, #fff1b8, #e9b949, #9a6512, #f6d77a, #b07a1c, #fff1b8)', boxShadow: '0 0 10px 2px rgba(244,201,93,.45), 0 3px 6px rgba(0,0,0,.6)' }}>
      <div className="h-full w-full rounded-full p-[3px]" style={{ background: '#2a170b' }}>
        <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full"
          style={{ border: '1px solid #e9b949', background: 'radial-gradient(circle at 35% 30%, #fffaf0 0%, #f3e3bf 70%, #d9bf86 100%)' }}>
          {logo
            ? <img src={logo} alt="Logo" className="h-[88%] w-[88%] object-contain" />
            : <span className="text-[26px] font-black" style={{ color: '#6b3f0e', fontFamily: 'Georgia, serif' }}>{initials}</span>}
        </div>
      </div>
    </div>
  );
}

// Optional images: put these files in client/public. If a file is missing, nothing shows in its place.
//   bis-logo.png   = the BIS hallmark logo (only if your shop is BIS registered)
//   bill-banner-no-necklace.png = full-width banner for the top of the A4 bill
function OptionalImg({ src, className, fallback = null, render, missing }) {
  const [ok, setOk] = useState(true);
  if (!render) {
    if (!ok) return fallback;
    return <img src={src} alt="" className={className} onError={() => setOk(false)} />;
  }
  // render mode: wrap the image in a layout; show `missing` instead when the file is not there
  if (!ok) return missing ?? null;
  // Fixed banner shape: a taller picture is trimmed top and bottom (kept centred), so the header never grows.
  return render(
    <div className="w-full overflow-hidden" style={{ aspectRatio: '3.5 / 1' }}>
      <img src={src} alt="" className="block h-full w-full object-cover" style={{ objectPosition: '50% 55%' }} onError={() => setOk(false)} />
    </div>
  );
}

function A4Invoice({ invoice, shop, logo, tz, copy, detailed, returns }) {
  const lines = invoice.lines || [];
  const backOf = returnedMap(returns);
  const notes = changeNotes(invoice, returns);
  const cust = invoice.customer || {};
  const gstPct = Number(invoice.gstPercent ?? 3);
  const gstRates = [...new Set(lines.filter((l) => Number(l.breakup?.gst) > 0).map((l) => Number(l.charges?.gstPercent ?? invoice.gstPercent ?? 3)).filter(Number.isFinite))].sort((a, b) => a - b);
  const gstRateLabel = (divisor = 1) => (gstRates.length ? gstRates : [gstPct]).map((rate) => `${Number((rate / divisor).toFixed(2))}%`).join(', ');
  const subtotal = Number(invoice.subtotal || 0);
  const discount = Number(invoice.discount || 0);
  const taxableAmount = Number(invoice.taxable ?? (subtotal - discount));
  const gst = Number(invoice.gst || 0);
  const igst = Number(invoice.igst || 0);
  const cgst = igst > 0 ? 0 : Number(invoice.cgst ?? gst / 2);
  const sgst = igst > 0 ? 0 : Number(invoice.sgst ?? gst - gst / 2);
  const roundOff = Math.round((Number(invoice.grandTotal || 0) - (subtotal - discount + gst)) * 100) / 100;
  const totNet = lines.reduce((t, l) => t + Number(l.netWeight || 0), 0);
  const totGross = lines.reduce((t, l) => t + Number(l.grossWeight || 0), 0);
  const totMaking = lines.reduce((t, l) => t + makingOf(l), 0);
  // Table columns. A bill with only artificial jewellery gets its own short table:
  // Particulars, HUID, Pcs, Net Wt, Taxable Amt. Gold / silver bills get the full jewellery table.
  const artificialOnly = lines.length > 0 && lines.every((l) => l.artificial || l.metal === 'artificial');
  const particulars = (l) => (
    <>
      {l.name}
      {backOf[l.barcode] && <div className="mt-0.5 block w-fit rounded px-1 text-[9px] font-bold normal-case text-white" style={{ background: '#a3262f' }}>{backOf[l.barcode]}</div>}
    </>
  );
  const COL = {
    hsn: { key: 'hsn', head: <>HSN<br />Code</>, left: true, cell: hsnOf },
    slno: { key: 'slno', head: <>Sl.<br />No.</>, cls: 'text-center', cell: (_, index) => index + 1 },
    name: { key: 'name', head: 'Particulars', left: true, cls: 'uppercase', cell: particulars },
    huid: { key: 'huid', head: 'HUID', cls: 'text-center', cell: (l) => l.huid || '' },
    purity: { key: 'purity', head: 'Purity', cls: 'text-center', cell: (l) => l.purity },
    pcs: { key: 'pcs', head: 'Pcs', cls: 'text-center', cell: () => 1, total: () => lines.length },
    gross: { key: 'gross', head: <>Gross<br />Wt.</>, cls: 'text-right', cell: (l) => w3(l.grossWeight), total: () => w3(totGross) },
    net: { key: 'net', head: <>Net<br />Wt.</>, cls: 'text-right', cell: (l) => w3(l.netWeight), total: () => w3(totNet) },
    rate: { key: 'rate', head: <>Rate<br />Per Gm</>, cls: 'text-right', cell: (l) => (l.ratePerGram ? n2(l.ratePerGram) : 'Fixed') },
    making: {
      key: 'making', head: <>Making<br />Charges</>, cls: 'text-right',
      cell: (l) => <>{makingOf(l) ? n2(makingOf(l)) : ''}{makingHow(l) && makingOf(l) > 0 && <div className="text-[9px] text-slate-500">{makingHow(l)}</div>}</>,
      total: () => (totMaking ? n2(totMaking) : ''),
    },
    remark: { key: 'remark', head: 'Remark', cls: 'text-left whitespace-pre-wrap break-words align-top', cell: () => invoice.remark || '' },
    taxable: { key: 'taxable', head: <>Taxable<br />Amt</>, cls: 'text-right', cell: (l) => n2(taxableOf(l)), total: () => n2(subtotal) },
  };
  const cols = artificialOnly
    ? [{ ...COL.slno, w: '6%' }, { ...COL.name, w: '32%' }, { ...COL.huid, w: '12%' }, { ...COL.pcs, w: '8%' }, { ...COL.remark, w: '24%' }, { ...COL.taxable, w: '18%' }]
    : [
        { ...COL.hsn, w: '7%' }, { ...COL.name, w: '21%' }, { ...COL.huid, w: '10%' }, { ...COL.purity, total: undefined, w: '6%' },
        { ...COL.pcs, total: undefined, w: '4%' }, { ...COL.gross, w: '8%' }, { ...COL.net, w: '8%' }, { ...COL.rate, w: '9%' },
        { ...COL.making, w: '12%' }, { ...COL.taxable, w: '15%' },
      ];
  const balance = Math.max(Math.round((Number(invoice.grandTotal || 0) - Number(invoice.amountPaid ?? invoice.grandTotal ?? 0)) * 100) / 100, 0);
  const at = invoice.createdAt || new Date();
  const name = (shop.name || 'Avira Jewellers').toUpperCase();

  // Payment modes the way the shop writes them: By Cash / RTGS / UPI / Card, only the ones used.
  const MODE = { exchange: 'Exchange', cash: 'By Cash', bank: 'RTGS', upi: 'UPI', card: 'Card' };
  const paid = Object.keys(MODE)
    .map((m) => [m, (invoice.payments || []).filter((p) => p.mode === m).reduce((t, p) => t + Number(p.amount || 0), 0)])
    .filter(([, v]) => v > 0);

  const B = '1px solid #7a5530';
  const th = 'px-1 py-1 text-center align-middle text-[10.5px] font-bold leading-tight';
  const td = 'px-1.5 py-0.5 align-top';
  const vline = { borderLeft: B };
  const info = (k, v, w = 'w-[68px]') => (
    <div className="flex"><span className={`${w} shrink-0`}>{k}</span><span>: {v || ''}</span></div>
  );

  return (
    <div className="font-sans text-[11px] leading-snug text-black">
      {/* ───── Header: the shop's banner image, or the drawn header if it is missing ───── */}
      <OptionalImg src="/bill-banner-no-necklace.png" className="hidden" fallback={null} render={(img) => (
        <div style={{ borderTop: `3px double ${GOLD_TEXT}`, borderBottom: `3px double ${GOLD_TEXT}`, background: '#5c0a12' }}>
          <div className="relative">
            {img}
            <div className="absolute left-0 top-0 flex h-[84%] w-[22%] items-center justify-center">
              <img src={aviraLogo} alt="Avira Jewels logo" className="h-[90%] w-[90%] object-contain" />
            </div>
            {/* Phone, address, licence and GSTIN written on the banner itself, along its bottom edge */}
            <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 px-3 pb-1.5 pt-6 text-[11px]"
              style={{ background: 'linear-gradient(180deg, transparent 0%, rgba(45,0,6,.55) 45%, rgba(45,0,6,.85) 100%)', color: '#fbe3a0', textShadow: '0 1px 2px rgba(0,0,0,.8)' }}>
              <div className="w-48 font-bold">{shop.phone && <span className="rounded-full px-2 py-0.5" style={{ border: `1px solid ${GOLD_TEXT}`, background: 'rgba(0,0,0,.25)' }}>☎ {shop.phone}</span>}</div>
              <div className="flex-1 text-center font-semibold">{shop.address}</div>
              <div className="w-48 break-all text-right text-[9px] font-semibold leading-tight">
                {shop.licenseNo && <div>Lic No : {shop.licenseNo}</div>}
                {shop.gstin && <div>GSTIN No : {shop.gstin}</div>}
              </div>
            </div>
            {copy && <div className="absolute right-2 top-1.5 border border-dashed border-white bg-black/30 px-1.5 text-[9px] font-bold tracking-widest text-white">DUPLICATE</div>}
          </div>
        </div>
      )} missing={(
        <>
        {/* ───── Header banner ───── */}
        <div className="relative overflow-hidden px-4 pb-2 pt-1.5"
          style={{
            background: `repeating-linear-gradient(45deg, rgba(255,215,130,.035) 0 2px, transparent 2px 9px), radial-gradient(ellipse at 50% 40%, #74491f 0%, ${BROWN} 55%, #1a0f07 100%)`,
            color: '#fff', borderTop: `3px double ${GOLD_TEXT}`, borderBottom: `3px double ${GOLD_TEXT}`,
          }}>
          <div className="text-center text-[10px] tracking-[0.25em]" style={{ color: GOLD_TEXT }}>❖ || श्री || ❖</div>
          <div className="flex items-center justify-between gap-3">
            <div className="flex w-40 shrink-0 justify-start">
              <img src={aviraLogo} alt="Avira Jewels logo" className="h-20 w-36 object-contain" />
            </div>
            <div className="mt-1 min-w-0 flex-1 text-center">
              <div className="whitespace-nowrap text-[36px] font-black leading-tight tracking-wide"
                style={{
                  background: 'linear-gradient(180deg, #fff6cf 0%, #f4c95d 45%, #c98b1f 70%, #f7dc8a 100%)',
                  WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent',
                  filter: 'drop-shadow(0 2px 0 #5a3309) drop-shadow(0 3px 4px rgba(0,0,0,.55))',
                  fontFamily: '"Noto Serif Devanagari", Georgia, serif',
                }}>
                {name}
              </div>
              {/* gold ornament line under the name */}
              <div className="mx-auto mt-0.5 flex w-3/4 items-center gap-2" aria-hidden>
                <span className="h-px flex-1" style={{ background: `linear-gradient(90deg, transparent, ${GOLD_TEXT})` }} />
                <span className="text-[9px]" style={{ color: GOLD_TEXT }}>◆</span>
                <span className="h-px flex-1" style={{ background: `linear-gradient(90deg, ${GOLD_TEXT}, transparent)` }} />
              </div>
            </div>
            <div className="flex w-40 shrink-0 items-center justify-end gap-2 pr-1">
              <LogoBadge logo={logo} name={shop.name || 'Avira Jewellers'} />
              <OptionalImg src="/bis-logo.png" className="h-14 w-14 rounded bg-white object-contain p-0.5" />
            </div>
          </div>
          <div className="mt-1 flex items-end justify-between gap-3 text-[11px]">
            <div className="w-44 font-bold">{shop.phone && <span className="rounded-full px-2 py-0.5" style={{ border: `1px solid ${GOLD_TEXT}` }}>☎ {shop.phone}</span>}</div>
            <div className="flex-1 text-center font-semibold">{shop.address}</div>
            <div className="w-44 break-all text-right text-[9px] leading-tight">
              {shop.licenseNo && <div>Lic No : {shop.licenseNo}</div>}
              {shop.gstin && <div>GSTIN No : {shop.gstin}</div>}
            </div>
          </div>
          {copy && <div className="absolute right-3 top-1.5 border border-dashed border-white px-1.5 text-[9px] font-bold tracking-widest">DUPLICATE</div>}
        </div>
        </>
      )} />

      {/* ───── Bill body: one bordered box like the printed bill ───── */}
      <div className="relative mt-2 overflow-hidden rounded-sm" style={{ border: '1.5px solid #7a5530' }}>
        {/* Customer and invoice details */}
        <div className="flex justify-between px-2 py-1.5" style={{ borderBottom: B, background: '#fdf8ee' }}>
          <div className="space-y-px">
            {info('Name', <b>{(cust.name || 'Walk-in customer').toUpperCase()}</b>)}
            {info('Address', (cust.address || 'N/A').toUpperCase())}
            {info('Date of Birth', cust.dob ? fmtDate(cust.dob, 'UTC') : 'N/A')}
            <div className="h-2" />
            {info('Mobile No', cust.phone || 'N/A')}
            {info('PAN No.', cust.pan || 'N/A')}
            {info('GST No', cust.gstin || 'N/A')}
          </div>
          <div className="w-[270px] space-y-px">
            <div className="mb-1 ml-12 inline-block rounded-full px-3 py-0.5 text-[11px] font-bold tracking-[0.15em]" style={{ background: BROWN, color: GOLD_TEXT }}>TAX INVOICE</div>
            {info('GSTN No.', <b>{shop.gstin}</b>, 'w-[80px]')}
            {info('H.M.Lic. No', <b>{shop.licenseNo}</b>, 'w-[80px]')}
            {info('Invoice No.', <b>{invoice.invoiceNo}</b>, 'w-[80px]')}
            {info('Date & Time', <b>{fmtDate(at, tz)}&nbsp;&nbsp;{fmtTime(at, tz)}</b>, 'w-[80px]')}
          </div>
        </div>

        {/* Items: vertical lines only, tall body, totals row at the bottom */}
        <div className="relative">
          {logo && <img src={logo} alt="" aria-hidden className="pointer-events-none absolute left-1/2 top-1/2 h-20 w-20 -translate-x-1/2 -translate-y-1/2 object-contain opacity-[0.07]" />}
          <table className="relative w-full border-collapse">
            <colgroup>{cols.map((c) => <col key={c.key} style={{ width: c.w }} />)}</colgroup>
            <thead>
              <tr style={{ borderBottom: B, background: 'linear-gradient(180deg, #fbefcf, #f1dca5)', color: '#4a2c12' }}>
                {cols.map((c, k) => <th key={c.key} className={`${th} ${c.left ? 'text-left' : ''}`} style={k ? vline : undefined}>{c.head}</th>)}
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={l.barcode} className={i === 0 ? '[&>td]:pt-1.5' : ''}>
                  {cols.map((c, k) => {
                    if (c.key === 'remark') {
                      return i === 0 ? <td key={c.key} rowSpan={lines.length} className={`${td} ${c.cls || ''}`} style={k ? vline : undefined}>{invoice.remark || ''}</td> : null;
                    }
                    return <td key={c.key} className={`${td} ${c.cls || ''}`} style={k ? vline : undefined}>{c.cell(l, i)}</td>;
                  })}
                </tr>
              ))}
              {/* Small gap under the pieces. It shrinks as pieces are added, so the bill only grows as much as needed. */}
              <tr style={{ height: `${Math.max(14, 60 - lines.length * 20)}px` }}>
                {cols.map((c, k) => <td key={c.key} style={k ? vline : undefined} />)}
              </tr>
              <tr className="font-bold" style={{ borderTop: B, borderBottom: B, background: '#fbf3df' }}>
                {cols.map((c, k) => <td key={c.key} className={`${td} text-right`} style={k ? vline : undefined}>{c.total ? c.total() : ''}</td>)}
              </tr>
            </tbody>
          </table>
        </div>

        {/* Words, narration and payment on the left; metal exchange points fill the open center column. */}
        <div className="flex">
          <div className="flex-1">
            <div className="px-2 py-0.5" style={{ borderBottom: B }}>Rs.: <b className="italic" style={{ color: '#5a3309' }}>{amountInWords(invoice.grandTotal)}</b></div>
            {(!artificialOnly || notes.length > 0) && <div className="px-2 py-0.5" style={{ borderBottom: B }}>
              {!artificialOnly && <>Narration :{invoice.remark && <span className="pl-1 font-semibold whitespace-pre-line">{invoice.remark}</span>}</>}
              {notes.map((n) => <div key={n} className="pl-2 font-semibold" style={{ color: '#a3262f' }}>{n}</div>)}
            </div>}
            <div className="flex gap-10 px-2 pt-1 pl-10">
              {paid.length
                ? paid.map(([m, v]) => <div key={m} className="text-center leading-tight"><div>{MODE[m]}</div><div>{n2(v)}</div></div>)
                : <div className="text-center leading-tight"><div>By Cash</div><div>{n2(0)}</div></div>}
            </div>
            <div className="px-2 pb-1.5 pt-2">Dt: {fmtShortDate(at, tz)} [On -] Description : {(cust.name || '').toUpperCase()}</div>
          </div>
          {!artificialOnly && <div className="w-[220px] shrink-0 px-1.5 pb-1 pt-1.5" style={{ borderLeft: B, borderTop: B }}>
            <div className="mb-1 text-center text-[10px] font-bold" style={{ color: '#5a3309' }}>L POINTS: EXCHANGE &amp; RETURN VALUE</div>
            <div className="grid grid-cols-2 gap-x-1 gap-y-1 text-[8.5px] font-semibold leading-tight">
              <span>916 EXCHANGE: 100%</span><span>916 RETURNS: 92%</span>
              <span>833 EXCHANGE: 100%</span><span>833 RETURNS: 83%</span>
              <span>750 EXCHANGE: 100%</span><span>750 RETURNS: 75%</span>
            </div>
          </div>}
          <div className="w-[210px]" style={{ borderLeft: B }}>
            <div className="px-1.5 py-0.5 leading-tight">
              {[
                ['Less Disc.', discount],
                ['Taxable Amt.', taxableAmount],
                ...(gst > 0 ? [
                  [`ADD CGST ${gstRateLabel(2)}`, cgst],
                  [`ADD SGST ${gstRateLabel(2)}`, sgst],
                  [`ADD IGST ${gstRateLabel()}`, igst],
                ] : []),
                ['Round Off', roundOff],
              ].map(([k, v]) => <div key={k} className="flex justify-between"><span>{k}</span><span>{n2(v)}</span></div>)}
            </div>
            <div className="flex justify-between px-1.5 py-1 text-[12.5px] font-extrabold" style={{ borderTop: B, background: BROWN, color: GOLD_TEXT }}>
              <span>Net Payable</span><span>₹ {n2(invoice.grandTotal)}</span>
            </div>
          </div>
        </div>

        {/* Footer: balance and signatures */}
        <div className="px-2 pb-1.5 pt-1" style={{ borderTop: B }}>
          <div className="text-center">Balance Amt{balance > 0 ? ` : ${n2(balance)}` : ''}</div>
          <div className="mt-6 flex items-end justify-between px-10">
            <span>Customer Signature</span>
            <span className="font-bold" style={{ color: '#5a3309' }}>For M/S {name}</span>
          </div>
          {artificialOnly && <div className="mt-2 text-center text-[9px] font-bold" style={{ color: '#5a3309' }}>Exchange &amp; Return (Only on Forming Mangalsutra)</div>}
        </div>
        <div className="py-1 text-center text-[10px] font-semibold tracking-wider"
          style={{ background: `linear-gradient(90deg, ${BROWN}, #6b4423, ${BROWN})`, color: GOLD_TEXT }}>
          ✦ Thank you for shopping with us · Visit again ✦
        </div>
      </div>
    </div>
  );
}

/* ───────────────────────── Thermal 80 mm (unchanged layout) ───────────────────────── */
function ThermalInvoice({ invoice, shop, logo, tz, copy, detailed, returns }) {
  const lines = invoice.lines || [];
  const artificialOnly = lines.length > 0 && lines.every((l) => l.artificial || l.metal === 'artificial');
  const backOf = returnedMap(returns);
  const notes = changeNotes(invoice, returns);
  const cust = invoice.customer || {};
  const pay = (invoice.payments || []).map((p) => `${p.mode === 'bank' ? 'BANK' : p.mode.toUpperCase()}${p.mode === 'exchange' && p.ref ? ` (${p.ref})` : ''} ${money(p.amount)}`).join(', ');
  const taxable = Number(invoice.taxable ?? (Number(invoice.subtotal || 0) - Number(invoice.discount || 0)));
  const roundOff = Math.round((Number(invoice.grandTotal || 0) - (taxable + Number(invoice.gst || 0))) * 100) / 100;
  return (
    <>
      {copy && <div className="mb-2 rounded border border-dashed border-slate-400 py-1 text-center text-xs font-bold tracking-widest text-slate-500">DUPLICATE COPY</div>}
      <div className="flex flex-col items-center border-b border-paper-line pb-3 text-center">
        {logo && <img src={logo} alt="" className="h-10" />}
        <div className="text-lg font-extrabold text-ink">{shop.name || 'Jewellery shop'}</div>
        {shop.address && <div className="text-slate-500">{shop.address}</div>}
        {shop.phone && <div className="text-slate-500">Ph {shop.phone}</div>}
        {shop.gstin && <div className="text-slate-500">GSTIN {shop.gstin}</div>}
        <div className="mt-2 font-bold">Tax invoice {invoice.invoiceNo}</div>
        <div className="text-slate-500">{invoice.createdAt ? fmtDateTime(invoice.createdAt, tz) : ''}</div>
      </div>
      <div className="py-2 text-slate-600">
        <div>Customer: {cust.name || 'Walk-in customer'}</div>
        <div>Phone: {cust.phone || 'N/A'}</div>
        <div>Address: {cust.address || 'N/A'}</div>
        <div>Date of birth: {cust.dob ? fmtDate(cust.dob, 'UTC') : 'N/A'}</div>
        <div>PAN: {cust.pan || 'N/A'}</div>
        <div>GSTIN: {cust.gstin || 'N/A'}</div>
      </div>
      <div className="divide-y divide-paper-line">
        {lines.map((l, i) => (
          <div key={l.barcode} className="py-1.5">
            <div className="flex justify-between font-semibold"><span>{l.name}</span><span>{money(artificialOnly ? (l.breakup?.taxable ?? l.total) : l.total)}</span></div>
            {backOf[l.barcode] && <div className="font-bold text-red-700">{backOf[l.barcode]}</div>}
            <div className="text-slate-500">{l.barcode} · {l.purity}{l.huid ? ` · HUID ${l.huid}` : ''}{!artificialOnly && ` · net ${l.netWeight} g`}</div>
            {artificialOnly && i === 0 && invoice.remark && <div className="whitespace-pre-wrap break-words"><b>Remark:</b> {invoice.remark}</div>}
          </div>
        ))}
      </div>
      <dl className="mt-3 space-y-1">
        <div className="flex justify-between"><dt>Value</dt><dd>{money(invoice.subtotal)}</dd></div>
        {invoice.discount > 0 && <div className="flex justify-between"><dt>Discount</dt><dd>-{money(invoice.discount)}</dd></div>}
        <div className="flex justify-between"><dt>Taxable amount</dt><dd>{money(taxable)}</dd></div>
        {invoice.gst > 0 && (invoice.igst > 0
          ? <div className="flex justify-between"><dt>IGST</dt><dd>{money(invoice.igst)}</dd></div>
          : <>
              <div className="flex justify-between"><dt>CGST</dt><dd>{money(invoice.cgst ?? invoice.gst / 2)}</dd></div>
              <div className="flex justify-between"><dt>SGST</dt><dd>{money(invoice.sgst ?? invoice.gst - invoice.gst / 2)}</dd></div>
            </>)}
        {roundOff !== 0 && <div className="flex justify-between text-slate-500"><dt>Round off</dt><dd>{roundOff > 0 ? '+' : '−'}{money(Math.abs(roundOff))}</dd></div>}
        <div className="flex justify-between border-t border-paper-line pt-1 text-base font-extrabold text-ink"><dt>Total</dt><dd>{money(invoice.grandTotal)}</dd></div>
      </dl>
      <div className="mt-3 text-slate-600">Paid by: {pay}</div>
      {!artificialOnly && invoice.remark && <div className="mt-1 whitespace-pre-line"><b>Remark:</b> {invoice.remark}</div>}
      {notes.map((n) => <div key={n} className="mt-1 font-semibold text-red-700">{n}</div>)}
      {artificialOnly && <div className="mt-2 font-semibold">Exchange &amp; Return (Only on Forming Mangalsutra)</div>}
    </>
  );
}

// Invoice and print. A4 or thermal (80 mm). Uses the shop details frozen on the bill, so old bills never change.
// Customer details are carried through to both the printed invoice and the customer's bill link.
export default function InvoiceView({ invoice, format = 'a4', copy = false, detailed = false, returns }) {
  // The customer's bill link has no login, so settings can be empty there. Fall back safely.
  const auth = useAuth();
  const settings = auth?.settings || {};
  const tz = settings.timezone || 'Asia/Kolkata';
  const shop = invoice.shop?.name ? invoice.shop : { name: settings.shopName, address: settings.address, phone: settings.phone, gstin: settings.gstin, licenseNo: settings.licenseNo };
  const logo = settings.logo || invoice.shopLogo; // shopLogo comes with the customer's bill link
  const thermal = format === 'thermal';
  const props = { invoice, shop, logo, tz, copy, detailed, returns: (returns || invoice.returns || []).filter((r) => !r.status || r.status === 'completed') };

  return (
    <div id="invoice" className={`relative mx-auto bg-white ${thermal ? 'card max-w-[80mm] p-3 text-xs' : 'max-w-[210mm] p-3 shadow-sm print:p-0 print:shadow-none'}`}
      style={{ WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}>
      <style>{`@media print { @page { size: ${thermal ? '80mm auto' : 'A4'}; margin: ${thermal ? '3mm' : '8mm'}; } #invoice, #invoice * { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }`}</style>
      {invoice.status === 'void' && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center" aria-hidden>
          <div className="-rotate-12 rounded-lg border-[6px] border-red-600/70 px-6 py-2 text-5xl font-black tracking-widest text-red-600/70">CANCELLED</div>
        </div>
      )}
      {thermal ? <ThermalInvoice {...props} /> : <A4Invoice {...props} />}
    </div>
  );
}
