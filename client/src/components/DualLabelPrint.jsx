import { CompactLabel } from './TripleLabelPrint';

const LABEL_W = 50;
const LABEL_H = 25;

export default function DualLabelPrint({ items, shop }) {
  const rows = [];
  for (let index = 0; index < items.length; index += 2) rows.push(items.slice(index, index + 2));

  const printCss = `
    @page { size: 100mm 25mm; margin: 0; }
    @media print {
      #dual-labels { display: block !important; width: 100mm !important; margin: 0 !important; padding: 0 !important; }
      #dual-labels .dual-row {
        display: flex !important;
        width: 100mm !important;
        height: 25mm !important;
        margin: 0 !important;
        padding: 0 !important;
        overflow: hidden !important;
        break-inside: avoid !important;
        page-break-inside: avoid !important;
        break-after: page;
        page-break-after: always;
      }
      #dual-labels .dual-row:last-child { break-after: auto; page-break-after: auto; }
      #dual-labels .dual-slot { display: flex !important; align-items: center; justify-content: center; flex: 0 0 50mm !important; width: 50mm !important; height: 25mm !important; margin: 0 !important; padding: 0 !important; overflow: hidden !important; }
      #dual-labels .triple-slot { display: flex; align-items: center; justify-content: center; width: 50mm; height: 25mm; overflow: hidden; }
      #dual-labels .triple-content { width: 45mm; height: 19.5mm; display: flex; flex-direction: column; align-items: flex-start; justify-content: center; overflow: hidden; color: #000; background: #fff; text-align: left; }
      #dual-labels .triple-text { box-sizing: border-box; width: 100%; height: 2.7mm; flex: 0 0 2.7mm; padding-left: var(--barcode-inset, 0mm); overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: 6.75pt; line-height: 2.7mm; }
      #dual-labels .triple-shop { font-weight: bold; }
      #dual-labels .triple-barcode { display: block; width: 43.5mm; height: 7.95mm; flex: 0 0 7.95mm; margin-top: 0.45mm; }
      #dual-labels .triple-code { width: 43.5mm; height: 2.85mm; flex: 0 0 2.85mm; overflow: hidden; white-space: nowrap; text-align: center; font-family: monospace; font-weight: bold; font-size: 7.5pt; line-height: 2.85mm; }
      #dual-labels .dual-blank { visibility: hidden !important; }
    }
  `;

  return (
    <>
      <style>{printCss}</style>
      <div id="dual-labels" className="hidden">
        {rows.map((row, rowIndex) => (
          <div className="dual-row flex h-[25mm] w-[100mm] overflow-hidden" key={`row-${rowIndex}`}>
            {row.map((item, slotIndex) => (
              <div className="dual-slot h-[25mm] w-[50mm] shrink-0 overflow-hidden" key={`${item._id}-${rowIndex}-${slotIndex}`}>
                <CompactLabel item={item} shop={shop} barcodeWidthMm={43.5} />
              </div>
            ))}
            {row.length === 1 && <div className="dual-slot dual-blank h-[25mm] w-[50mm] shrink-0" aria-hidden="true" />}
          </div>
        ))}
      </div>
    </>
  );
}
