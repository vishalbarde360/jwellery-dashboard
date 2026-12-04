import { Fragment } from 'react';
import { money } from '../status';
import { fmtDateTime } from '../format';
import { useAuth } from '../context/AuthContext';

const MAROON = '#521B24';
const GOLD = '#B58A2E';
const CREAM = '#FBF6EE';

const n2 = (v) => Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const w3 = (v) => (v === undefined || v === null || v === '' ? '' : Number(v).toFixed(3));
const hsnOf = (l) => l.hsn || (l.metal === 'artificial' ? '7117' : '7113');
const stoneOf = (l) => Math.max(Math.round((Number(l.grossWeight || 0) - Number(l.netWeight || 0)) * 1000) / 1000, 0);
const taxableOf = (l) => Number(l.breakup?.subtotal ?? l.total ?? 0);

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

/* ───────────────────────── A4 tax invoice (jewellery style) ───────────────────────── */
function A4Invoice({ invoice, shop, logo, tz, copy, detailed }) {
  const lines = invoice.lines || [];
  const cust = invoice.customer || {};
  const showPan = !detailed; // the public bill link never shows the PAN
  const gstPct = Number(invoice.gstPercent ?? 3);
  const subtotal = Number(invoice.subtotal || 0);
  const discount = Number(invoice.discount || 0);
  const gst = Number(invoice.gst || 0);
  const roundOff = Math.round((Number(invoice.grandTotal || 0) - (subtotal - discount + gst)) * 100) / 100;
  const totPcs = lines.length;
  const totGross = lines.reduce((t, l) => t + Number(l.grossWeight || 0), 0);
  const totNet = lines.reduce((t, l) => t + Number(l.netWeight || 0), 0);
  const payBy = (m) => (invoice.payments || []).filter((p) => p.mode === m).reduce((t, p) => t + Number(p.amount || 0), 0);
  const upiRef = (invoice.payments || []).filter((p) => p.mode === 'upi' && p.ref).map((p) => p.ref).join(', ');

  const cell = 'border border-[#c9b48a] px-1.5 py-1';
  const head = `${cell} text-[10px] font-bold uppercase leading-tight text-white`;
  const row = (k, v) => (
    <div className="flex gap-2"><span className="w-20 shrink-0 font-semibold">{k}</span><span>: {v || ''}</span></div>
  );

  return (
    <div className="text-[11px] leading-snug text-slate-900" style={{ border: `2px solid ${MAROON}` }}>
      {/* Shop header */}
      <div className="relative px-4 py-3 text-center" style={{ background: MAROON, color: '#F3E8CC' }}>
        {logo && <img src={logo} alt="" className="absolute left-3 top-1/2 h-14 -translate-y-1/2 rounded bg-white/90 p-1" />}
        <div className="text-[10px] tracking-[0.3em]" style={{ color: GOLD }}>|| श्री ||</div>
        <div className="text-3xl font-extrabold tracking-wide" style={{ color: '#E9C979' }}>{(shop.name || 'Avira Jewellers').toUpperCase()}</div>
        {shop.address && <div className="mt-0.5 text-[11px]">{shop.address}</div>}
        {shop.phone && <div className="text-[11px] font-semibold">Mob: {shop.phone}</div>}
        {copy && <div className="absolute right-3 top-2 rounded border border-dashed border-[#E9C979] px-2 py-0.5 text-[9px] font-bold tracking-widest">DUPLICATE COPY</div>}
      </div>
      <div className="h-1" style={{ background: GOLD }} />

      {/* Customer + invoice details */}
      <div className="grid grid-cols-2" style={{ borderBottom: `1px solid ${MAROON}` }}>
        <div className="space-y-0.5 p-2" style={{ borderRight: `1px solid ${MAROON}` }}>
          {row('Name', (cust.name || 'Walk-in customer').toUpperCase())}
          {row('Address', (cust.address || '').toUpperCase())}
          {row('Mobile No', cust.phone)}
          {showPan && row('PAN No', cust.pan)}
          {row('GST No', cust.gstin || 'NA')}
        </div>
        <div className="p-2">
          <div className="mb-1 text-center text-sm font-extrabold tracking-wider" style={{ color: MAROON }}>TAX INVOICE</div>
          <div className="space-y-0.5">
            {row('GSTIN No', shop.gstin)}
            {row('Invoice No', <b>{invoice.invoiceNo}</b>)}
            {row('Date & Time', invoice.createdAt ? fmtDateTime(invoice.createdAt, tz) : '')}
          </div>
        </div>
      </div>

      {/* Items */}
      <table className="w-full border-collapse">
        <thead style={{ background: MAROON }}>
          <tr>
            <th className={head}>HSN Code</th>
            <th className={`${head} text-left`}>Particulars</th>
            <th className={head}>HUID</th>
            <th className={head}>Purity</th>
            <th className={head}>Pcs</th>
            <th className={head}>Stone Wt</th>
            <th className={head}>Net Wt</th>
            <th className={head}>Taxable Amt</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <Fragment key={l.barcode}>
              <tr className="align-top">
                <td className={`${cell} text-center`}>{hsnOf(l)}</td>
                <td className={cell}><div className="font-semibold uppercase">{l.name}</div><div className="text-[9px] text-slate-500">{l.barcode}</div></td>
                <td className={`${cell} text-center`}>{l.huid || ''}</td>
                <td className={`${cell} text-center`}>{l.purity}</td>
                <td className={`${cell} text-center`}>1</td>
                <td className={`${cell} text-right`}>{w3(stoneOf(l))}</td>
                <td className={`${cell} text-right`}>{w3(l.netWeight)}</td>
                <td className={`${cell} text-right font-semibold`}>{n2(taxableOf(l))}</td>
              </tr>
            </Fragment>
          ))}
          {/* Empty rows so a short bill still looks like a full invoice */}
          {Array.from({ length: Math.max(0, 6 - lines.length) }).map((_, i) => (
            <tr key={`e${i}`} className="h-6">{Array.from({ length: 8 }).map((__, j) => <td key={j} className={cell} />)}</tr>
          ))}
          <tr className="font-bold" style={{ background: CREAM }}>
            <td className={cell} colSpan={4}>Total</td>
            <td className={`${cell} text-center`}>{totPcs}</td>
            <td className={`${cell} text-right`}>{w3(Math.max(totGross - totNet, 0))}</td>
            <td className={`${cell} text-right`}>{w3(totNet)}</td>
            <td className={`${cell} text-right`}>{n2(subtotal)}</td>
          </tr>
        </tbody>
      </table>

      {/* Amount in words */}
      <div className="px-2 py-1.5 font-semibold" style={{ borderBottom: `1px solid ${MAROON}` }}>
        Rs. in words: <span className="font-bold" style={{ color: MAROON }}>{amountInWords(invoice.grandTotal)}</span>
      </div>

      {/* Payment + tax summary */}
      <div className="grid grid-cols-[1fr_15rem]" style={{ borderBottom: `1px solid ${MAROON}` }}>
        <div className="space-y-1 p-2" style={{ borderRight: `1px solid ${MAROON}` }}>
          <div className="font-bold" style={{ color: MAROON }}>Payment details</div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-0.5">
            <div>By Cash: <b>{n2(payBy('cash'))}</b></div>
            <div>By UPI: <b>{n2(payBy('upi'))}</b>{upiRef && <span className="text-slate-500"> ({upiRef})</span>}</div>
            <div>By Card: <b>{n2(payBy('card'))}</b></div>
            <div>RTGS / Bank: <b>{n2(payBy('bank'))}</b></div>
          </div>
          <div className="pt-1">Description: {(cust.name || '').toUpperCase()}</div>
          <div className="pt-2 text-[9px] text-slate-500">
            Goods once sold will be exchanged as per shop policy. Subject to local jurisdiction.
          </div>
        </div>
        <div className="p-2">
          <dl className="space-y-0.5">
            <div className="flex justify-between"><dt>Taxable value</dt><dd>{n2(subtotal)}</dd></div>
            {discount > 0 && <div className="flex justify-between"><dt>Less discount</dt><dd>-{n2(discount)}</dd></div>}
            {Number(invoice.igst) > 0
              ? <div className="flex justify-between"><dt>Add IGST {gstPct}%</dt><dd>{n2(invoice.igst)}</dd></div>
              : <>
                  <div className="flex justify-between"><dt>Add CGST {gstPct / 2}%</dt><dd>{n2(invoice.cgst ?? gst / 2)}</dd></div>
                  <div className="flex justify-between"><dt>Add SGST {gstPct / 2}%</dt><dd>{n2(invoice.sgst ?? gst - gst / 2)}</dd></div>
                </>}
            {roundOff !== 0 && <div className="flex justify-between"><dt>Round off</dt><dd>{roundOff > 0 ? '+' : '-'}{n2(Math.abs(roundOff))}</dd></div>}
          </dl>
          <div className="mt-1 flex justify-between rounded px-1.5 py-1 text-sm font-extrabold text-white" style={{ background: MAROON }}>
            <span>Net Payable</span><span>₹ {n2(invoice.grandTotal)}</span>
          </div>
        </div>
      </div>

      {/* Signatures */}
      <div className="grid grid-cols-2 px-3 pb-2 pt-10">
        <div className="self-end font-semibold">Customer Signature</div>
        <div className="text-right">
          <div className="font-bold" style={{ color: MAROON }}>For {(shop.name || 'Avira Jewellers').toUpperCase()}</div>
          <div className="mt-6 text-slate-500">Authorised Signatory</div>
        </div>
      </div>
      <div className="py-1 text-center text-[10px] font-semibold text-white" style={{ background: MAROON }}>
        Thank you for shopping with us. Visit again!
      </div>
    </div>
  );
}

/* ───────────────────────── Thermal 80 mm (unchanged layout) ───────────────────────── */
function ThermalInvoice({ invoice, shop, logo, tz, copy, detailed }) {
  const lines = invoice.lines || [];
  const cust = invoice.customer || {};
  const showPan = !detailed;
  const pay = (invoice.payments || []).map((p) => `${p.mode === 'bank' ? 'BANK' : p.mode.toUpperCase()} ${money(p.amount)}`).join(', ');
  const taxable = Number(invoice.subtotal || 0) - Number(invoice.discount || 0);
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
      {(cust.name || cust.phone) && (
        <div className="py-2 text-slate-600">
          <div>Customer: {cust.name} {cust.phone}</div>
          {cust.gstin && <div>GSTIN {cust.gstin}</div>}
          {showPan && cust.pan && <div>PAN {cust.pan}</div>}
        </div>
      )}
      <div className="divide-y divide-paper-line">
        {lines.map((l) => (
          <div key={l.barcode} className="py-1.5">
            <div className="flex justify-between font-semibold"><span>{l.name}</span><span>{money(l.total)}</span></div>
            <div className="text-slate-500">{l.barcode} · {l.purity}{l.huid ? ` · HUID ${l.huid}` : ''} · net {l.netWeight} g</div>
          </div>
        ))}
      </div>
      <dl className="mt-3 space-y-1">
        <div className="flex justify-between"><dt>Value</dt><dd>{money(invoice.subtotal)}</dd></div>
        {invoice.discount > 0 && <div className="flex justify-between"><dt>Discount</dt><dd>-{money(invoice.discount)}</dd></div>}
        {invoice.igst > 0
          ? <div className="flex justify-between"><dt>IGST</dt><dd>{money(invoice.igst)}</dd></div>
          : <>
              <div className="flex justify-between"><dt>CGST</dt><dd>{money(invoice.cgst ?? invoice.gst / 2)}</dd></div>
              <div className="flex justify-between"><dt>SGST</dt><dd>{money(invoice.sgst ?? invoice.gst - invoice.gst / 2)}</dd></div>
            </>}
        {roundOff !== 0 && <div className="flex justify-between text-slate-500"><dt>Round off</dt><dd>{roundOff > 0 ? '+' : '−'}{money(Math.abs(roundOff))}</dd></div>}
        <div className="flex justify-between border-t border-paper-line pt-1 text-base font-extrabold text-ink"><dt>Total</dt><dd>{money(invoice.grandTotal)}</dd></div>
      </dl>
      <div className="mt-3 text-slate-600">Paid by: {pay}</div>
    </>
  );
}

// Invoice and print. A4 or thermal (80 mm). Uses the shop details frozen on the bill, so old bills never change.
// detailed = the customer's bill link. PAN is never shown there.
export default function InvoiceView({ invoice, format = 'a4', copy = false, detailed = false }) {
  // The customer's bill link has no login, so settings can be empty there. Fall back safely.
  const auth = useAuth();
  const settings = auth?.settings || {};
  const tz = settings.timezone || 'Asia/Kolkata';
  const shop = invoice.shop?.name ? invoice.shop : { name: settings.shopName, address: settings.address, phone: settings.phone, gstin: settings.gstin, licenseNo: settings.licenseNo };
  const logo = settings.logo || invoice.shop?.logo;
  const thermal = format === 'thermal';
  const props = { invoice, shop, logo, tz, copy, detailed };

  return (
    <div id="invoice" className={`relative mx-auto bg-white ${thermal ? 'card max-w-[80mm] p-3 text-xs' : 'max-w-[210mm] p-3 shadow-sm print:p-0 print:shadow-none'}`}
      style={{ WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}>
      <style>{`@media print { @page { size: ${thermal ? '80mm auto' : 'A4'}; margin: ${thermal ? '3mm' : '8mm'}; } #invoice, #invoice * { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }`}</style>
      {thermal ? <ThermalInvoice {...props} /> : <A4Invoice {...props} />}
    </div>
  );
}
