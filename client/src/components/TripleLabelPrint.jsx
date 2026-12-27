import { useEffect, useRef } from 'react';
import JsBarcode from 'jsbarcode';

export function CompactLabel({ item, shop, barcodeWidthMm = 29 }) {
  const ref = useRef(null);
  const artificial = item.metal === 'artificial' || /^ART-/i.test(String(item.sku || ''));
  useEffect(() => {
    try {
      JsBarcode(ref.current, item.barcode || '0', {
        format: 'CODE128', width: 1, height: 60, displayValue: false,
        margin: 0, marginLeft: 10, marginRight: 10,
      });
      const barcodeWidth = Number(ref.current.getAttribute('viewBox')?.split(/\s+/)[2]);
      if (barcodeWidth > 0) {
        ref.current.parentElement.style.setProperty('--barcode-inset', `${(barcodeWidthMm * 10) / barcodeWidth}mm`);
      }
    } catch { /* Match the existing label's handling of invalid barcodes. */ }
  }, [item.barcode, barcodeWidthMm]);

  return (
    <div className="triple-slot">
      <div className="triple-content">
        <div className="triple-text triple-shop">{shop || 'Avira Jewellers'}</div>
        <div className="triple-text">{item.name}</div>
        <div className="triple-text">{artificial ? 'Artificial' : [item.purity, item.netWeight != null ? `${item.netWeight} g` : ''].filter(Boolean).join(' · ')}</div>
        <svg ref={ref} className="triple-barcode" preserveAspectRatio="none" aria-label={`Barcode ${item.barcode}`} />
        <div className="triple-code">{item.barcode}</div>
      </div>
    </div>
  );
}

export default function TripleLabelPrint({ items, shop }) {
  const rows = [];
  for (let index = 0; index < items.length; index += 3) rows.push(items.slice(index, index + 3));

  return (
    <>
      <style>{`
        @page { size: 105mm 15mm; margin: 0; }
        @media print {
          #triple-labels { display: block !important; width: 105mm !important; margin: 0 !important; padding: 0 !important; }
          #triple-labels .triple-row { display: flex; align-items: center; gap: 2mm; box-sizing: border-box; width: 105mm; height: 15mm; padding: 0 1mm; overflow: hidden; break-inside: avoid; page-break-inside: avoid; break-after: page; page-break-after: always; }
          #triple-labels .triple-row:last-child { break-after: auto; page-break-after: auto; }
          #triple-labels .triple-slot { flex: 0 0 33mm; width: 33mm; height: 15mm; display: flex; align-items: center; justify-content: center; overflow: hidden; }
          #triple-labels .triple-content { width: 30mm; height: 13mm; display: flex; flex-direction: column; align-items: flex-start; justify-content: center; color: #000; background: #fff; text-align: left; overflow: hidden; }
          #triple-labels .triple-text { box-sizing: border-box; width: 100%; height: 1.8mm; flex: 0 0 1.8mm; padding-left: var(--barcode-inset, 0mm); overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: 5pt; line-height: 1.8mm; }
          #triple-labels .triple-shop { font-weight: bold; }
          #triple-labels .triple-barcode { display: block; width: 29mm; height: 5.5mm; flex: 0 0 5.5mm; margin-top: 0.1mm; }
          #triple-labels .triple-code { width: 29mm; height: 2mm; flex: 0 0 2mm; overflow: hidden; white-space: nowrap; text-align: center; font-family: monospace; font-weight: bold; font-size: 5.5pt; line-height: 2mm; }
        }
      `}</style>
      <div id="triple-labels" className="hidden">
        {rows.map((row, index) => (
          <div className="triple-row" key={index}>
            {row.map((item) => <CompactLabel key={item._id} item={item} shop={shop} />)}
          </div>
        ))}
      </div>
    </>
  );
}
